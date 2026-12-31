import { almacenLocal } from './almacen.js';
import { automaticos } from './automaticos.js';
import { cierreReciente } from './cierre.js';
import { quincenasPendientes, tocaCuadrar } from './cuadre.js';
import { cargar, completar, leerConexion, llamar, sincronizar } from './datos.js';
import { verDeuda } from './deudas.js';
import { DIAS_ANTES as UN_MES_ANTES, fechasSugeridas, fijosAlDia } from './eventos.js';
import { ahora, sumarDias } from './fechas.js';
import { preguntaDeTraspaso, rotulo, signo } from './pantallas/comunes.js';
import { objetivosVencidos } from './objetivos.js';
import { elegirPeriodo } from './periodos.js';
import { umbrales } from './presupuesto.js';
import { categoriasDe } from './registro.js';
import { correoAtrasado, faltanPorRevisar, pendientes } from './revision.js';
import { resumenTarjeta } from './tarjeta.js';
import { dinero, fecha } from './ui.js';

const ANTES = 2;
const DESPUES = 3;
const HORIZONTE = 40;
const CUANDO = { [-1]: 'venció ayer', 0: 'vence hoy', 1: 'vence mañana' };
const SIN_DETALLES = { titulo: 'Tienes algo por ver', destino: 'inicio' };
const TODO_AL_DIA = { titulo: 'Te aviso al guardar cada movimiento', destino: 'inicio' };
const RECORDATORIOS = ['inicio', 'revisar', 'deudas', 'cuadre', 'cierre', 'ahorros'];
const CABEN = 3;

const diasHasta = (hoy, dia) => (Date.parse(dia) - Date.parse(hoy)) / 86400000;

const cuando = (dias) => CUANDO[dias] ?? (dias > 0 ? `vence en ${dias} días` : `venció hace ${-dias} días`);

function asuntosConFecha(estado, hoy) {
  const { cuentas, movimientos, planes, deudas, dolar, config } = estado;
  const tarjetas = cuentas.filter(({ clase }) => clase === 'credito').flatMap((cuenta) => resumenTarjeta({
    cuenta, movimientos, planes, hoy, tasa: config.tasaRef, dolar,
  }).cortes.filter(({ pendiente }) => pendiente.CRC > 0 || pendiente.USD > 0)
    .map(({ vence }) => ({ nombre: `Pago de ${cuenta.nombre}`, vence })));
  const cuotas = deudas.filter(({ clase }) => clase !== 'preste').flatMap((deuda) => verDeuda(deuda, movimientos, hoy, sumarDias(hoy, ANTES))
    .cuotas.map(({ vence }) => ({ nombre: `Cuota de ${deuda.persona}`, vence })));
  const pagos = [...tarjetas, ...cuotas, ...fijosAlDia(estado, hoy).filter(({ automatico, destinoId }) => !automatico && !destinoId).map(({ nombre, proximo }) => ({ nombre, vence: proximo }))]
    .map((pago) => ({ ...pago, dias: diasHasta(hoy, pago.vence) }))
    .filter(({ dias }) => dias <= ANTES && dias >= -DESPUES)
    .sort((a, b) => a.dias - b.dias)
    .map(({ nombre, dias }) => ({ texto: `${nombre} ${cuando(dias)}`, destino: 'deudas' }));
  const quincena = quincenasPendientes(estado, hoy).some((dia) => diasHasta(hoy, dia) >= -DESPUES);
  const cortes = cuentas.filter((cuenta) => cuenta.clase === 'credito' && diasHasta(hoy, tocaCuadrar(cuenta, hoy)) >= -DESPUES)
    .map(({ nombre }) => ({ texto: `Cerró el corte de ${nombre}: cuádralo`, destino: 'cuadre' }));
  const vencidos = objetivosVencidos(estado, hoy).filter(({ vence }) => diasHasta(hoy, vence) >= -DESPUES)
    .map(({ nombre }) => ({ texto: `Venció tu objetivo ${nombre}: pásalo a tu cuenta`, destino: 'ahorros' }));
  const cierre = cierreReciente(estado, hoy)?.hasta === sumarDias(hoy, -1);
  const seViene = cuentas.length > 0 && fechasSugeridas(estado, hoy).find((suya) => sumarDias(suya.fecha, -UN_MES_ANTES) === hoy);
  return [
    ...pagos, ...(quincena ? [{ texto: '¿Ya entró tu quincena?', destino: 'inicio' }] : []), ...cortes, ...vencidos,
    ...(cierre ? [{ texto: 'Mira cómo te fue en la quincena', destino: 'cierre' }] : []),
    ...(seViene ? [{ texto: `Se viene ${seViene.nombre}: ¿vas a gastar algo?`, destino: 'inicio' }] : []),
  ];
}

export function avisoDe(estado, hoy) {
  const faltan = faltanPorRevisar(estado);
  const [primero, ...resto] = [
    ...asuntosConFecha(estado, hoy),
    correoAtrasado(estado) && { texto: 'No se están leyendo tus correos', destino: 'revisar' },
    faltan > 0 && { texto: faltan === 1 ? '1 movimiento por revisar' : `${faltan} movimientos por revisar`, destino: 'revisar' },
  ].filter(Boolean);
  if (!primero) return null;
  const cuerpo = resto.map(({ texto }) => (texto.endsWith('?') ? texto : `${texto}.`)).join(' ');
  return { titulo: primero.texto, ...(cuerpo && { cuerpo }), destino: primero.destino };
}

function avisoDeGuardados(estado, nuevos) {
  const textos = nuevos.map((m) => `${rotulo(estado, m).titulo} · ${signo(m)}${dinero(m.monto, m.moneda)}`);
  if (nuevos.length > 1) {
    const lista = nuevos.length > CABEN ? [...textos.slice(0, CABEN), `${nuevos.length - CABEN} más`] : textos;
    return { titulo: `${nuevos.length} movimientos guardados`, cuerpo: `${new Intl.ListFormat('es').format(lista)}.`, destino: 'movimientos' };
  }
  const [{ id, estado: cual, categoriaId, directo, tipo }] = nuevos;
  const duda = pendientes(estado).find(({ m }) => m.id === id);
  if (duda?.pregunta === 'doble') return { titulo: '¿Te cobraron dos veces?', cuerpo: `${textos[0]}.`, destino: `revisar/${id}` };
  if (duda?.pregunta === 'traspaso') return { titulo: preguntaDeTraspaso(duda.posibles), cuerpo: `${textos[0]}.`, destino: `revisar/${id}` };
  if (cual === 'por_revisar') return { titulo: textos[0], cuerpo: 'Guardado, falta que lo revises.', destino: `revisar/${id}` };
  if (directo && tipo === 'traslado') return { titulo: textos[0], cuerpo: 'Si no fue eso, tócalo.', destino: `editar/${id}` };
  const categoria = categoriasDe(estado.categorias).find((suya) => suya.id === categoriaId);
  return { titulo: textos[0], cuerpo: categoria ? `Guardado en ${categoria.nombre}.` : 'Guardado.', destino: `editar/${id}` };
}

function textoDeTope({ categorias }, { categoriaId, subtipoId, gastado, tope, queda, hasta }) {
  const categoria = categoriasDe(categorias).find(({ id }) => id === categoriaId);
  const { nombre } = categoria.subtipos.find(({ id }) => id === subtipoId) ?? categoria;
  if (queda < 0) return { titulo: `Te pasaste en ${nombre}`, detalle: `Vas ${dinero(-queda)} por encima del tope.` };
  if (!queda) return { titulo: `Llegaste al tope de ${nombre}`, detalle: `Es lo que pusiste hasta el ${fecha(hasta)}.` };
  return { titulo: `Ya vas por el ${Math.floor((gastado / tope) * 100)}\u00a0% de ${nombre}`, detalle: `Te quedan ${dinero(queda)} hasta el ${fecha(hasta)}.` };
}

function avisoDeTopes(antes, estado, hoy) {
  const { periodo } = elegirPeriodo(estado, 'quincena', undefined, hoy);
  const clave = ({ categoriaId, subtipoId }) => `${categoriaId}/${subtipoId}`;
  const faltaban = umbrales(antes, periodo, hoy).filter(({ resta }) => resta > 0);
  const cruzados = umbrales(estado, periodo, hoy)
    .filter((umbral) => umbral.resta <= 0 && faltaban.some((otro) => clave(otro) === clave(umbral) && otro.nivel === umbral.nivel));
  const topes = [...new Map(cruzados.map((umbral) => [clave(umbral), umbral])).values()].sort((a, b) => b.gastado / b.tope - a.gastado / a.tope);
  if (!topes.length) return undefined;
  const [{ titulo, detalle }, ...otros] = topes.map((tope) => textoDeTope(estado, { ...tope, hasta: periodo.hasta }));
  return { titulo, cuerpo: [detalle, ...otros.map((otro) => `${otro.titulo}.`)].join(' '), destino: `analisis/${periodo.id}/${topes[0].categoriaId}` };
}

export function novedades(previo, actual, hoy) {
  const [antes, estado] = [previo, actual].map((cual) => automaticos(cual, hoy).estado);
  const vistos = new Set(antes.movimientos.filter((m) => m.estado !== 'ignorado').map(({ id }) => id));
  const nuevos = estado.movimientos.filter((m) => !vistos.has(m.id) && m.origen !== 'manual' && m.estado !== 'ignorado')
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  return [nuevos.length > 0 && avisoDeGuardados(estado, nuevos), avisoDeTopes(antes, estado, hoy)].filter(Boolean);
}

export const fechasDeAviso = (estado, hoy) => Array.from({ length: HORIZONTE }, (_, i) => sumarDias(hoy, i))
  .filter((dia) => asuntosConFecha(estado, dia).length);

export async function renovarAvisos(registro, estado, hoy, conexion, { almacen = almacenLocal, enviar = llamar, siempre } = {}) {
  const suscripcion = await registro?.pushManager?.getSubscription();
  let previo;
  await almacen((_, meta) => { previo = meta.avisos; });
  if (!suscripcion) {
    if (previo) await almacen((_, { avisos, ...meta }) => ({ meta: { ...meta, avisosPerdidos: true } }));
    return;
  }
  const datos = { suscripcion: suscripcion.endpoint, fechas: fechasDeAviso(estado, hoy) };
  const avisos = { conexion, datos };
  if (!siempre && JSON.stringify(avisos) === JSON.stringify(previo)) return;
  await enviar('guardarAvisos', datos, conexion);
  await almacen((_, { avisosPerdidos, registro: viejo, ...meta }) => ({ meta: { ...meta, avisos } }));
}

export async function activarAvisos(estado, hoy, { registro, conexion = leerConexion(), almacen = almacenLocal, enviar = llamar } = {}) {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error('Tu iPhone tiene apagados los avisos de Finanzas. Enciéndelos en Settings, Notifications, Finanzas.');
  }
  const trabajador = registro ?? await navigator.serviceWorker.ready;
  const { llave } = await enviar('llaveDeAvisos', {}, conexion);
  const vieja = await trabajador.pushManager.getSubscription();
  await vieja?.unsubscribe();
  await trabajador.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llave });
  await renovarAvisos(trabajador, estado, hoy, conexion, { almacen, enviar, siempre: true });
  await enviar('probarAviso', {}, conexion);
}

export async function avisar(registro, { almacen = almacenLocal, enviar = llamar, espera = 10000 } = {}) {
  const hoy = ahora().slice(0, 10);
  let avisos = [SIN_DETALLES];
  let conexion;
  let estado;
  try {
    await almacen((_, meta) => {
      conexion = meta.avisos?.conexion;
      return { meta: { ...meta, recibido: new Date().toISOString() } };
    });
    const antes = completar(await cargar(almacen));
    const { error } = await Promise.race([
      sincronizar({ almacen, enviar: (datos) => enviar('sincronizar', datos, conexion) }),
      new Promise((resolver) => { setTimeout(resolver, espera, { error: 'tarde' }); }),
    ]);
    const despues = completar(await cargar(almacen));
    ({ estado } = automaticos(despues, hoy));
    const nuevos = novedades(antes, despues, hoy);
    avisos = nuevos.length ? nuevos : [avisoDe(estado, hoy) ?? (error ? SIN_DETALLES : TODO_AL_DIA)];
  } catch (error) {
    console.error(error);
  }
  const viejos = await registro.getNotifications().catch(() => []);
  for (const { titulo, cuerpo, destino } of avisos) await registro.showNotification(titulo, { body: cuerpo, data: destino });
  if (RECORDATORIOS.includes(avisos[0].destino)) for (const viejo of viejos) if (RECORDATORIOS.includes(viejo.data)) viejo.close();
  if (!estado) return;
  await navigator.setAppBadge?.(faltanPorRevisar(estado));
  await renovarAvisos(registro, estado, hoy, conexion, { almacen, enviar });
}
