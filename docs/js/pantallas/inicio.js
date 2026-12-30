import { ahorrosDe, totalAhorrado } from '../ahorros.js';
import { porCategoria } from '../analisis.js';
import { cierreReciente } from '../cierre.js';
import { tocaCuadrar } from '../cuadre.js';
import { leerConexion } from '../datos.js';
import { aCRC, tasaDel } from '../dinero.js';
import { sumarDias } from '../fechas.js';
import { icono } from '../iconos.js';
import { abiertas, puedoPagar, resumen, saldoBanco } from '../motor.js';
import { objetivosVencidos } from '../objetivos.js';
import { patrimonio } from '../patrimonio.js';
import { elegirPeriodo } from '../periodos.js';
import { presupuestos } from '../presupuesto.js';
import { categoriasDe, leerMonto } from '../registro.js';
import { resumenTarjeta } from '../tarjeta.js';
import { cabecera, campo, cifra, enAmbas, fecha, ficha, formulario, grupo, h, insignia, MONEDAS, monto, renglon, selector, subtitulo, sumaEnAmbas, total } from '../ui.js';
import { encenderAvisos } from './ajustes.js';
import { loQueViene } from './calendario.js';
import {
  alCambio, avisoDeFijoNuevo, avisosDeFijos, avisosDeQuincena, conBarra, contraLimite, contraTope, faltaElDolar, filaDeDeudas, filaDeMovimiento, iconoDeCategoria, modoDePeriodo, rangoDe,
  resumenDeCorreos,
} from './comunes.js';

const SVG = 'http://www.w3.org/2000/svg';
const DIAS_A_LA_VISTA = 5;
const PAGOS_A_LA_VISTA = 3;

function arco(parte) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 300 158');
  svg.setAttribute('class', 'arco');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<defs><linearGradient id="tono"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#60a5fa"/></linearGradient></defs>
    <path d="M20 148a130 130 0 0 1 260 0"/>${parte > 0 ? `<path d="M20 148a130 130 0 0 1 260 0" pathLength="100" stroke="url(#tono)" stroke-dasharray="${parte * 100} 200"/>` : ''}`;
  return svg;
}

function gastosDelPeriodo({ estado, hoy }) {
  const modo = modoDePeriodo();
  const { periodo } = elegirPeriodo(estado, modo, undefined, hoy);
  const { categorias: todas, queda } = presupuestos(estado, periodo, hoy);
  const categorias = todas.filter((suya) => suya.queda !== undefined);
  const gastos = porCategoria(estado, periodo.desde, hoy);
  const sobra = queda < 0 ? `Te pasaste por ${total(-queda)}` : `Quedan ${total(queda)}`;
  return [
    subtitulo(modo === 'mes' ? 'Este mes' : 'Esta quincena', h('span', null, rangoDe(periodo))),
    grupo(
      renglon({
        icono: 'chart-bar', color: 'morado', titulo: 'Gastos', href: '#analisis', valor: total(gastos.total),
        detalle: categorias.length ? `${sobra} en lo que tiene tope` : 'Ver en qué se va',
      }),
      categorias.map((suyo) => {
        const categoria = categoriasDe(estado.categorias).find(({ id }) => id === suyo.id);
        const [nombre, color] = iconoDeCategoria(categoria);
        const { parte, color: colorDeBarra, detalle, clase } = contraTope(suyo);
        return conBarra(renglon({
          icono: nombre, color, titulo: categoria.nombre, detalle, clase, valor: total(suyo.gastado), href: `#analisis/${periodo.id}/${suyo.id}`,
        }), parte, colorDeBarra);
      }),
      filaDeDeudas(estado, periodo, hoy, gastos),
      !categorias.length && renglon({ icono: 'plus', color: 'menta', titulo: 'Poner un presupuesto', detalle: 'Cuánto quieres gastar por quincena en cada cosa', href: '#categorias' })),
  ];
}

function filaDeCuenta({ estado: { movimientos, planes, dolar, config }, hoy }, cuenta) {
  if (cuenta.clase === 'debito') {
    const saldo = saldoBanco(cuenta, movimientos, hoy);
    return renglon({ ...(cuenta.efectivo ? { icono: 'wallet', color: 'verde' } : { icono: 'bank', color: 'menta' }), titulo: cuenta.nombre, ...enAmbas(saldo, cuenta.moneda), clase: saldo < 0 ? 'mal' : '', href: `#movimientos/${cuenta.id}` });
  }
  const { cupo } = resumenTarjeta({ cuenta, movimientos, planes, hoy, tasa: config.tasaRef, dolar });
  const { parte, color, ...datos } = contraLimite(cuenta, cupo, tasaDel(dolar, hoy)?.compra);
  const fila = renglon({ icono: 'credit-card', color: 'azul', titulo: cuenta.nombre, ...datos });
  return parte === undefined ? fila : conBarra(fila, parte, color);
}

const cuentas = (ctx) => [
  subtitulo('Cuentas'),
  grupo(abiertas(ctx.estado, ctx.hoy).map((cuenta) => filaDeCuenta(ctx, cuenta))),
];

const sinDolar = (ctx) => [
  cabecera('Inicio'),
  faltaElDolar(),
  cuentas(ctx),
];

function filaDeAhorros({ estado, hoy }) {
  const apartado = estado.apartados.some(({ estado: cual }) => cual === 'ahorro');
  const donde = [...ahorrosDe(estado).map(({ nombre }) => nombre), apartado && 'apartado en tu banco'].filter(Boolean);
  return renglon(donde.length
    ? { icono: 'piggy-bank', color: 'verde', titulo: 'Ahorros', detalle: donde.join(', '), ...sumaEnAmbas(totalAhorrado(estado, hoy)), href: '#ahorros' }
    : { icono: 'piggy-bank', color: 'verde', titulo: 'Anotar tus ahorros', detalle: 'Aparte de tu disponible, con meta y aportes', href: '#ahorros' });
}

const avisosApagados = (ctx) => ctx.estado.avisosApagados && 'PushManager' in window && Notification.permission !== 'denied' && grupo(
  renglon({ icono: 'bell', color: 'naranja', titulo: 'Se apagaron los avisos', detalle: 'No te están llegando a este teléfono' }),
  encenderAvisos(ctx, 'Encender avisos', 'principal'));

function paraVer({ estado, hoy }) {
  const quincena = cierreReciente(estado, hoy);
  const cerradas = estado.cuentas.filter((cuenta) => cuenta.clase === 'credito' && sumarDias(tocaCuadrar(cuenta, hoy) ?? '2000-01-01', DIAS_A_LA_VISTA) >= hoy);
  const vencidos = objetivosVencidos(estado, hoy);
  return (quincena || cerradas.length > 0 || vencidos.length > 0) && grupo(
    vencidos.map(({ nombre }) => renglon({ icono: 'piggy-bank', color: 'naranja', titulo: `Venció tu objetivo ${nombre}`, detalle: 'Ya no gana interés. Pásalo a tu cuenta', href: '#ahorros' })),
    quincena && renglon({ icono: 'chart-bar', color: 'morado', titulo: 'Así te fue en la quincena', detalle: `Del ${rangoDe(quincena)}`, href: `#cierre/${quincena.id}` }),
    cerradas.map(({ nombre }) => renglon({ icono: 'scales', color: 'azul', titulo: `Cerró el corte de ${nombre}`, detalle: 'Compáralo con tu estado de cuenta', href: '#cuadre' })));
}

export function inicio(ctx) {
  const { estado, hoy } = ctx;
  const conectada = Boolean(leerConexion());
  if (!estado.cuentas.some(({ clase }) => clase === 'debito')) {
    return [cabecera('Inicio'), h('div', { class: 'vacio' }, insignia('wallet', 'menta'),
      h('p', null, `Para empezar, ${conectada ? '' : 'conecta tu hoja y luego '}agrega tu cuenta, tu tarjeta y tu quincena.`),
      h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes'))];
  }
  try {
    return completo(ctx, conectada);
  } catch (error) {
    if (estado.config.tasaRef) throw error;
    return sinDolar(ctx);
  }
}

function completo(ctx, conectada) {
  const { estado, hoy } = ctx;
  const r = resumen(estado, hoy);
  const pagos = r.proximos.filter(({ monto: cambio }) => cambio < 0).slice(0, PAGOS_A_LA_VISTA);
  const enTotal = patrimonio(estado, hoy).total;
  const enUso = abiertas(estado, hoy);
  const debitos = enUso.filter(({ clase }) => clase === 'debito');
  const conEfectivo = debitos.some(({ efectivo }) => efectivo);
  const cuadrados = debitos.filter(({ efectivo }) => !efectivo).map(({ cuadrado }) => cuadrado);
  const cuadrado = cuadrados.every(Boolean) && cuadrados.sort()[0];
  const ultimos = estado.movimientos.filter((m) => m.estado !== 'ignorado').sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3);
  const resultado = h('div', { role: 'status' });

  return [
    cabecera('Inicio'),
    h('div', { class: 'medidor' },
      arco(r.banco > 0 ? Math.min(1, Math.max(0, r.disponible / r.banco)) : 0),
      h('div', null,
        h('small', null, 'Disponible'),
        cifra(r.disponible),
        h('small', null, `de ${total(r.banco)} ${conEfectivo ? 'que tienes' : 'en el banco'}`),
        h('a', { class: `sello ${cuadrado ? 'entra' : ''}`, href: '#cuadre' },
          cuadrado && icono('check-circle'), cuadrado ? `Cuadrado hasta el ${fecha(cuadrado)}` : 'Sin cuadrar con el banco'))),
    h('div', { class: 'fichero' },
      ficha('credit-card', 'azul', 'Comprometido', total(r.comprometido), '', '#comprometido'),
      r.apartado > 0 && ficha('wallet', 'amarillo', 'Apartado', total(r.apartado)),
      r.margen < 0
        ? ficha('x-circle', 'rojo', 'Te faltan', total(-r.margen), 'mal')
        : ficha('shield-check', 'menta', 'Sin riesgo', total(r.margen))),
    h('p', { class: 'nota' }, r.margen < 0
      ? 'Es lo que falta para pagar a tiempo, contando las quincenas que vienen.'
      : 'Sin riesgo: lo que puedes gastar contando las quincenas que faltan y lo que vence antes.', ' ', alCambio(estado)),
    avisosApagados(ctx),
    avisosDeQuincena(ctx),
    avisosDeFijos(ctx),
    avisoDeFijoNuevo(ctx),
    paraVer(ctx),
    grupo(renglon(resumenDeCorreos(estado, conectada))),
    cuentas(ctx),
    gastosDelPeriodo(ctx),
    subtitulo('Lo que viene', h('a', { href: '#calendario' }, 'Ver calendario')),
    grupo(pagos.length
      ? pagos.map((cada) => renglon({ ...loQueViene(cada, hoy), href: '#calendario' }))
      : renglon({ icono: 'calendar-blank', color: 'menta', titulo: 'Nada por pagar', detalle: 'Aquí salen tus próximos pagos', href: '#calendario' })),
    subtitulo('Lo que tienes'),
    grupo(filaDeAhorros(ctx), renglon({
      icono: 'coins', color: 'amarillo', titulo: 'En total', detalle: 'Cuentas y ahorros, menos lo que debes', valor: total(enTotal), clase: enTotal < 0 ? 'mal' : '', href: '#analisis/total',
    })),
    ultimos.length > 0 && [
      subtitulo('Últimos movimientos', h('a', { href: '#movimientos' }, 'Ver todos')),
      grupo(ultimos.map((m) => filaDeMovimiento(estado, m))),
    ],
    subtitulo('¿Puedo pagar esto?'),
    formulario('Calcular', (datos) => {
      const cuenta = estado.cuentas.find(({ id }) => id === datos.cuentaId);
      const gasto = { monto: leerMonto(datos.monto), moneda: datos.moneda, cuentaId: cuenta.id };
      aCRC(gasto.monto, gasto.moneda, estado.config.tasaRef);
      const { alcanza, margenDespues } = puedoPagar(estado, hoy, gasto);
      resultado.replaceChildren(grupo(renglon({
        icono: alcanza ? 'check-circle' : 'x-circle', color: alcanza ? 'menta' : 'rojo', titulo: alcanza ? 'Sí alcanza' : 'No alcanza',
        detalle: alcanza ? 'Te quedaría' : 'Te faltarían', valor: total(Math.abs(margenDespues)), clase: alcanza ? '' : 'mal',
      })));
    }, grupo(
      campo('Monto', monto('monto', { required: true, placeholder: '0' })),
      campo('Moneda', selector('moneda', MONEDAS)),
      campo('Con', selector('cuentaId', enUso.map((c) => [c.id, c.nombre]))))),
    resultado,
  ];
}
