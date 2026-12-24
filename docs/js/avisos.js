import { almacenLocal } from './almacen.js';
import { quincenasPendientes } from './cuadre.js';
import { cargar, completar, leerConexion, llamar, sincronizar } from './datos.js';
import { verDeuda } from './deudas.js';
import { ahora, sumarDias } from './fechas.js';
import { correoAtrasado, faltanPorRevisar } from './revision.js';
import { resumenTarjeta } from './tarjeta.js';

const ANTES = 2;
const DESPUES = 3;
const HORIZONTE = 40;
const CUANDO = { [-1]: 'venció ayer', 0: 'vence hoy', 1: 'vence mañana' };
const SIN_DETALLES = { titulo: 'Tienes algo por ver', cuerpo: 'Toca para abrir la app.', destino: 'inicio' };
const TODO_AL_DIA = { titulo: 'Todo al día', cuerpo: 'Te aviso de noche solo si hace falta.', destino: 'inicio' };

const diasHasta = (hoy, dia) => (Date.parse(dia) - Date.parse(hoy)) / 86400000;

const cuando = (dias) => CUANDO[dias] ?? (dias > 0 ? `vence en ${dias} días` : `venció hace ${-dias} días`);

function asuntosConFecha(estado, hoy) {
  const { cuentas, movimientos, planes, deudas, fijos, config } = estado;
  const tarjetas = cuentas.filter(({ clase }) => clase === 'credito').flatMap((cuenta) => resumenTarjeta({
    cuenta, movimientos, planes, hoy, tasa: config.tasaRef,
  }).cortes.filter(({ pendiente }) => pendiente.CRC > 0 || pendiente.USD > 0)
    .map(({ vence }) => ({ nombre: `Pago de ${cuenta.nombre}`, vence, detalle: 'Toca para ver cuánto falta.' })));
  const cuotas = deudas.filter(({ clase }) => clase !== 'preste').flatMap((deuda) => verDeuda(deuda, movimientos, hoy, sumarDias(hoy, ANTES))
    .cuotas.map(({ vence }) => ({ nombre: `Cuota de ${deuda.persona}`, vence, detalle: 'Toca para anotar el pago.' })));
  const pagos = [...tarjetas, ...cuotas, ...fijos.map(({ nombre, proximo }) => ({ nombre, vence: proximo, detalle: 'Toca para anotar el pago.' }))]
    .map((pago) => ({ ...pago, dias: diasHasta(hoy, pago.vence) }))
    .filter(({ dias }) => dias <= ANTES && dias >= -DESPUES)
    .sort((a, b) => a.dias - b.dias)
    .map(({ nombre, dias, detalle }) => ({ texto: `${nombre} ${cuando(dias)}`, detalle, destino: 'deudas' }));
  const quincena = quincenasPendientes(estado, hoy).some((dia) => diasHasta(hoy, dia) >= -DESPUES);
  return [...pagos, ...(quincena ? [{ texto: '¿Ya entró tu quincena?', detalle: 'Toca para confirmarla.', destino: 'inicio' }] : [])];
}

export function avisoDe(estado, hoy) {
  const faltan = faltanPorRevisar(estado);
  const [primero, ...resto] = [
    ...asuntosConFecha(estado, hoy),
    correoAtrasado(estado) && { texto: 'No se están leyendo tus correos', detalle: 'Toca para leerlos ahora.', destino: 'revisar' },
    faltan > 0 && {
      texto: faltan === 1 ? '1 movimiento por revisar' : `${faltan} movimientos por revisar`,
      detalle: faltan === 1 ? 'Toca para clasificarlo.' : 'Toca para clasificarlos.', destino: 'revisar',
    },
  ].filter(Boolean);
  if (!primero) return null;
  const cuerpo = resto.map(({ texto }) => (texto.endsWith('?') ? texto : `${texto}.`)).join(' ');
  return { titulo: primero.texto, cuerpo: cuerpo || primero.detalle, destino: primero.destino };
}

export const fechasDeAviso = (estado, hoy) => Array.from({ length: HORIZONTE }, (_, i) => sumarDias(hoy, i))
  .filter((dia) => asuntosConFecha(estado, dia).length);

export async function renovarAvisos(registro, estado, hoy, conexion, { almacen = almacenLocal, enviar = llamar, siempre } = {}) {
  const suscripcion = await registro?.pushManager?.getSubscription();
  let previo;
  await almacen((_, meta) => { previo = meta.avisos; });
  if (!suscripcion) {
    if (previo) await almacen((_, { avisos, ...meta }) => ({ meta }));
    return;
  }
  const datos = { suscripcion: suscripcion.endpoint, fechas: fechasDeAviso(estado, hoy) };
  const avisos = { conexion, datos };
  if (!siempre && JSON.stringify(avisos) === JSON.stringify(previo)) return;
  await enviar('guardarAvisos', datos, conexion);
  await almacen((_, meta) => ({ meta: { ...meta, avisos } }));
}

export async function activarAvisos(estado, hoy) {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error('Tu iPhone tiene apagados los avisos de Finanzas. Enciéndelos en Settings, Notifications, Finanzas.');
  }
  const registro = await navigator.serviceWorker.ready;
  const { llave } = await llamar('llaveDeAvisos');
  await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llave });
  await renovarAvisos(registro, estado, hoy, leerConexion(), { siempre: true });
  await llamar('probarAviso');
}

export async function avisar(registro, { almacen = almacenLocal, enviar = llamar, espera = 10000 } = {}) {
  const hoy = ahora().slice(0, 10);
  let aviso = SIN_DETALLES;
  let conexion;
  let estado;
  try {
    await almacen((_, { avisos }) => { conexion = avisos?.conexion; });
    const { error } = await Promise.race([
      sincronizar({ almacen, enviar: (datos) => enviar('sincronizar', datos, conexion) }),
      new Promise((resolver) => { setTimeout(resolver, espera, { error: 'tarde' }); }),
    ]);
    estado = completar(await cargar(almacen));
    aviso = avisoDe(estado, hoy) ?? (error ? SIN_DETALLES : TODO_AL_DIA);
  } catch (error) {
    console.error(error);
  }
  const viejos = await registro.getNotifications().catch(() => []);
  await registro.showNotification(aviso.titulo, { body: aviso.cuerpo, data: aviso.destino });
  for (const viejo of viejos) viejo.close();
  if (!estado) return;
  await navigator.setAppBadge?.(faltanPorRevisar(estado));
  await renovarAvisos(registro, estado, hoy, conexion, { almacen, enviar });
}
