import { avisar } from './js/avisos.js';

const CACHE = 'finanzas-25';
const ARCHIVOS = ['./', 'estilos.css', 'manifest.webmanifest', 'iconos/180.png',
  ...['app', 'ui', 'iconos', 'almacen', 'datos', 'fechas', 'dinero', 'movimientos', 'tarjeta', 'deudas', 'proyeccion', 'motor', 'eventos', 'conviene', 'analisis', 'periodos', 'presupuesto', 'cuadre', 'cierre', 'registro', 'revision', 'ahorros', 'objetivos', 'calendario', 'patrimonio', 'automaticos', 'exportar', 'avisos',
    'pantallas/comunes', 'pantallas/inicio', 'pantallas/movimientos', 'pantallas/tarjeta', 'pantallas/deudas', 'pantallas/cuadre', 'pantallas/ajustes', 'pantallas/analisis', 'pantallas/calendario', 'pantallas/comprometido', 'pantallas/conviene', 'pantallas/eventos', 'pantallas/cierre', 'pantallas/categorias', 'pantallas/revisar', 'pantallas/dividir', 'pantallas/reglas', 'pantallas/ahorros', 'pantallas/objetivos',
  ].map((nombre) => `js/${nombre}.js`)];

async function actualizar(peticion) {
  const respuesta = await fetch(peticion, { cache: 'no-cache' });
  if (respuesta.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(peticion, respuesta.clone());
  }
  return respuesta;
}

self.addEventListener('install', (evento) => {
  evento.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ARCHIVOS.map((ruta) => new Request(ruta, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (evento) => evento.waitUntil(caches.keys()
  .then((nombres) => Promise.all(nombres.filter((nombre) => nombre !== CACHE).map((nombre) => caches.delete(nombre))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', (evento) => {
  const { request } = evento;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const nueva = actualizar(request.mode === 'navigate' ? './' : request.url);
  evento.waitUntil(nueva.catch(() => {}));
  evento.respondWith(caches.match(request, { ignoreSearch: true }).then((guardada) => guardada || nueva));
});

self.addEventListener('push', (evento) => evento.waitUntil(avisar(self.registration)));

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  evento.waitUntil(abrir(evento.notification.data));
});

async function abrir(destino) {
  const [ventana] = await self.clients.matchAll({ type: 'window' });
  if (!ventana) return self.clients.openWindow(new URL(`#${destino}`, self.registration.scope).href);
  await ventana.focus();
  return ventana.postMessage(destino);
}
