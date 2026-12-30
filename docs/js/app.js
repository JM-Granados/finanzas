import { automaticos } from './automaticos.js';
import { renovarAvisos } from './avisos.js';
import { cargar, completar, guardarLocal, leerConexion, llamar, sincronizar } from './datos.js';
import { ahora } from './fechas.js';
import { ahorros, moverAhorro } from './pantallas/ahorros.js';
import { ajustes } from './pantallas/ajustes.js';
import { analisis } from './pantallas/analisis.js';
import { calendario } from './pantallas/calendario.js';
import { categoria, categorias } from './pantallas/categorias.js';
import { cierre } from './pantallas/cierre.js';
import { comprometido } from './pantallas/comprometido.js';
import { selectorDeMoneda } from './pantallas/comunes.js';
import { meConviene } from './pantallas/conviene.js';
import { cuadre } from './pantallas/cuadre.js';
import { deudas } from './pantallas/deudas.js';
import { dividir } from './pantallas/dividir.js';
import { fechaImportante } from './pantallas/eventos.js';
import { inicio } from './pantallas/inicio.js';
import { editor, movimientos } from './pantallas/movimientos.js';
import { objetivo } from './pantallas/objetivos.js';
import { regla, reglas } from './pantallas/reglas.js';
import { revisar } from './pantallas/revisar.js';
import { tarjeta } from './pantallas/tarjeta.js';
import { faltanPorRevisar } from './revision.js';
import { cabecera, h, verTotalesEn } from './ui.js';

const contenido = document.getElementById('contenido');
const estadoRed = document.getElementById('red');
let estado;
let tocado = false;
let anterior;

const PESTANA = { tarjeta: 'deudas', analisis: 'inicio', ahorros: 'inicio', cierre: 'inicio', calendario: 'inicio', comprometido: 'inicio', conviene: 'inicio' };
const HOJAS = ['nuevo', 'editar', 'pagar', 'prestamo', 'fijo', 'categoria', 'dividir', 'regla', 'ahorro', 'objetivo', 'fecha'];
const EN_SU_MONEDA = [...HOJAS, 'ajustes', 'cuadre', 'reglas'];

function entrar() {
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  contenido.animate([{ opacity: 0, transform: quieto ? 'none' : 'translateY(40px)' }, { opacity: 1, transform: 'none' }],
    { duration: 320, easing: 'cubic-bezier(.23, 1, .32, 1)' });
}

const PANTALLAS = {
  inicio,
  movimientos,
  deudas,
  tarjeta,
  cuadre,
  ajustes,
  analisis,
  calendario,
  comprometido,
  cierre,
  categorias,
  categoria,
  reglas,
  regla,
  dividir,
  revisar,
  ahorros,
  ahorro: moverAhorro,
  objetivo,
  conviene: meConviene,
  fecha: fechaImportante,
  nuevo: (ctx, cuentaId, moneda, total, dia) => editor(ctx, cuentaId ? { cuentaId, moneda, total: Number(total), dia } : {}),
  editar: (ctx, id) => editor(ctx, { id }),
  pagar: (ctx, destinoId, moneda, total, dia) => editor(ctx, { destinoId, moneda, total: Number(total), dia }),
  prestamo: (ctx, tipo, deudaId, cual) => editor(ctx, { tipo, deudaId, ...(cual === 'extra' ? { extra: true } : cual && { total: Number(cual) }) }),
  fijo: (ctx, fijoId, con) => editor(ctx, { fijoId, conApartado: con === 'apartado' }),
};

async function recargar() {
  estado = completar(await cargar());
}

function contexto() {
  const momento = () => ahora();
  return {
    get estado() { return estado; },
    hoy: momento().slice(0, 10),
    momento,
    pintar,
    sincronizarAhora,
    actualizarCorreo,
    volver: () => history.back(),
    async guardar(cambios) {
      await guardarLocal(cambios);
      await recargar();
      tocado = false;
      if (![...HOJAS, 'ajustes'].includes(ruta()[0])) pintar();
      sincronizarAhora();
    },
  };
}

const ruta = () => (location.hash.slice(1) || 'inicio').split('/');

function pintar() {
  const [nombre, ...partes] = ruta();
  const cambiaDePantalla = nombre !== anterior;
  anterior = nombre;
  tocado = false;
  verTotalesEn(localStorage.getItem('moneda'), estado.config.tasaRef);
  let nodos;
  try {
    nodos = (PANTALLAS[nombre] ?? inicio)(contexto(), ...partes);
  } catch (error) {
    nodos = [cabecera('Algo no cuadra'), h('p', { class: 'aviso' }, error.message), h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes')];
  }
  contenido.replaceChildren(...nodos.flat(Infinity).filter(Boolean));
  const monedas = !EN_SU_MONEDA.includes(nombre) && selectorDeMoneda(contexto());
  if (monedas) contenido.querySelector('h1').after(monedas);
  const esHoja = HOJAS.includes(nombre);
  document.querySelector('.barra').hidden = esHoja;
  if (cambiaDePantalla && esHoja) entrar();
  for (const enlace of document.querySelectorAll('nav a')) enlace.toggleAttribute('aria-current', enlace.hash === `#${PESTANA[nombre] ?? nombre}`);
}

function repintar() {
  if (!tocado && ![...HOJAS, 'ajustes'].includes(ruta()[0])) pintar();
}

async function anotarAutomaticos() {
  try {
    const { cambios } = automaticos(estado, contexto().hoy);
    if (!cambios.fijos.length) return false;
    await guardarLocal(cambios);
    await recargar();
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}

async function sincronizarAhora() {
  if (!leerConexion()) {
    if (await anotarAutomaticos()) repintar();
    return undefined;
  }
  let resultado = await sincronizar();
  await recargar();
  if (!resultado.error && await anotarAutomaticos()) {
    resultado = await sincronizar();
    await recargar();
  }
  const { error, rechazado } = resultado;
  estadoRed.classList.toggle('mal', Boolean(error || rechazado));
  estadoRed.textContent = error ? `Sin sincronizar: ${error}`
    : rechazado ? `Un dato no se guardó en tu hoja: ${rechazado}.`
      : `Actualizado ${new Intl.DateTimeFormat('es-CR', { timeStyle: 'short' }).format(new Date(resultado.actualizado))}`;
  repintar();
  if (!error) ponerAlDiaLosAvisos().catch(console.error);
  return error;
}

async function ponerAlDiaLosAvisos() {
  navigator.setAppBadge?.(faltanPorRevisar(estado)).catch(() => {});
  await renovarAvisos(await trabajador, estado, contexto().hoy, leerConexion());
}

async function actualizarCorreo() {
  await sincronizarAhora();
  let quedan = true;
  while (quedan) ({ quedan } = await llamar('revisarCorreo'));
  await sincronizarAhora();
}

contenido.addEventListener('input', () => { tocado = true; });
contenido.addEventListener('toggle', () => { tocado = true; }, true);
addEventListener('hashchange', () => {
  pintar();
  scrollTo(0, 0);
  document.getElementById(ruta()[1])?.scrollIntoView();
});
addEventListener('online', sincronizarAhora);
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  await recargar();
  repintar();
  sincronizarAhora();
});
navigator.serviceWorker?.addEventListener('message', async ({ data }) => {
  await recargar();
  location.hash = data;
  pintar();
});
const trabajador = navigator.serviceWorker?.register('sw.js', { type: 'module', updateViaCache: 'none' });

if (history.length === 1 && location.hash) {
  const pedida = location.hash;
  history.replaceState(null, '', '#inicio');
  history.pushState(null, '', pedida);
}

await recargar();
pintar();
sincronizarAhora();
