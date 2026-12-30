import { ahorroDe, ahorrosDe } from './ahorros.js';
import { DEUDAS, nombreDeDeuda, porCategoria } from './analisis.js';
import { TABLAS } from './datos.js';
import { cadaCuanto, enOrden, siguePagandose, totales, verDeuda } from './deudas.js';
import { formato } from './dinero.js';
import { sumarMeses } from './fechas.js';
import { abiertas, resumen, saldoBanco } from './motor.js';
import { entra, gastoDevuelto, partesDe } from './movimientos.js';
import { nombreDeTipo } from './pantallas/comunes.js';
import { patrimonio } from './patrimonio.js';
import { elegirPeriodo } from './periodos.js';
import { presupuestos } from './presupuesto.js';
import { categoriasDe } from './registro.js';
import { planesPorPagar, resumenTarjeta } from './tarjeta.js';

const APP = 'finanzas';
const VERSION = 1;
const COLUMNAS = ['fecha', 'movimiento', 'efecto', 'monto', 'moneda', 'monto_cuenta', 'cuenta', 'destino', 'monto_destino', 'moneda_destino',
  'categoria', 'tipo', 'comercio', 'descripcion', 'persona', 'estado'];
const GUIA = [
  'Los montos del resumen usan punto para los miles y coma para los decimales. Los de la lista usan solo punto decimal.',
  'Una compra con tarjeta de crédito es gasto el día de la compra. El pago de la tarjeta es un traspaso entre mis cuentas, no otro gasto.',
  'En el gasto por categoría, las cuotas de tasa cero y los préstamos cuentan el día en que los pago, en Cuotas y préstamos.',
  'El tope es mi presupuesto de esta quincena, de un día de pago al siguiente, y ya incluye los pagos fijos de cada categoría. Las deudas no lo gastan.',
  'De paso es dinero que entra y sale sin ser mío: no es gasto ni ingreso.',
  'Los ahorros son cuentas aparte: no cuentan en el banco ni en lo disponible, y pasar plata ahí no es un gasto.',
  'Una devolución baja el gasto que me devolvieron: no es ingreso. Un movimiento dividido sale en una fila por cada parte.',
  'Comprometido es lo que ya debo separar para la tarjeta y para los pagos que vencen antes de la próxima quincena.',
  'Sin riesgo es lo que puedo gastar contando las quincenas que faltan y lo que vence antes.',
  'En la lista, "sin cuenta" no mueve ningún saldo y "por revisar" todavía no está confirmado.',
];

const sinNumeros = (texto = '') => texto.replace(/\d(?:[\s.\-/]*\d){3,}/g, '····');
const enCSV = (monto) => (monto === undefined ? '' : (monto / 100).toFixed(2));

function libre(texto) {
  const limpio = sinNumeros(texto);
  return /^[=+\-@\t\r]/.test(limpio) ? `'${limpio}` : limpio;
}

export function aCSV({ cuentas, movimientos, categorias, deudas }) {
  const buscar = (lista, id) => lista.find((objeto) => objeto.id === id);
  const filas = movimientos
    .filter(({ estado }) => estado !== 'ignorado')
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .flatMap(partesDe)
    .map((m) => {
      const categoria = buscar(categoriasDe(categorias), m.categoriaId);
      return [
        m.fecha.replace('T', ' '), gastoDevuelto(movimientos, m) ? 'Devolución' : nombreDeTipo(m.tipo), m.cuentaId ? (entra(m) ? 'entra' : 'sale') : 'sin cuenta',
        enCSV(m.monto), m.moneda, enCSV(m.montoCuenta), libre(buscar(cuentas, m.cuentaId)?.nombre), libre(buscar(cuentas, m.destinoId)?.nombre),
        enCSV(m.montoDestino), m.monedaDestino, libre(categoria?.nombre), libre(categoria && buscar(categoria.subtipos, m.subtipoId)?.nombre),
        libre(m.comercio), libre(m.descripcion || m.concepto), libre(buscar(deudas, m.deudaId)?.persona),
        m.estado === 'por_revisar' ? 'por revisar' : 'listo',
      ];
    });
  return [COLUMNAS, ...filas].map((fila) => fila.map((celda = '') => (/[",\n\r]/.test(celda) ? `"${celda.replaceAll('"', '""')}"` : celda)).join(',')).join('\n');
}

export function resumenTexto(estado, hoy) {
  const { cuentas, movimientos, planes, deudas, fijos, apartados, config } = estado;
  const r = resumen(estado, hoy);
  const { debo, meDeben } = totales(estado, hoy);
  const colones = (monto) => formato(monto, 'CRC');
  const { periodo } = elegirPeriodo(estado, 'quincena', undefined, hoy);
  const topes = new Map(presupuestos(estado, periodo, hoy).categorias.map(({ id, tope }) => [id, tope]));
  const porRevisar = movimientos.filter(({ estado: cual }) => cual === 'por_revisar').length;
  const seccion = (titulo, lineas) => (lineas.length ? [`${titulo}\n${lineas.map((linea) => `- ${linea}`).join('\n')}`] : []);

  const deTarjeta = (cuenta) => {
    const datos = { cuenta, movimientos, planes, hoy, tasa: config.tasaRef };
    const { cortes, cupo } = resumenTarjeta(datos);
    const nombre = sinNumeros(cuenta.nombre);
    return [
      ...cortes.flatMap(({ pendiente, vence }) => Object.entries(pendiente).filter(([, monto]) => monto)
        .map(([moneda, monto]) => `${nombre}: ${formato(monto, moneda)} vence el ${vence}`)),
      ...planesPorPagar(datos).filter(({ saldo }) => saldo).map(({ id, saldo, restantes }) => {
        const plan = planes.find((p) => p.id === id);
        return `${nombre}, tasa cero de ${sinNumeros(plan.comercio) || 'una compra'}: faltan ${restantes} de ${plan.plazo} cuotas, ${formato(saldo, plan.moneda)} (ya incluido arriba)`;
      }),
      ...(!Number.isFinite(cupo) ? [] : [`${nombre}: cupo disponible ${formato(cupo, cuenta.limite.moneda)}`]),
    ];
  };
  const dePrestamo = (deuda) => {
    const { saldo, cuotas: [cuota] } = verDeuda(deuda, movimientos, hoy, sumarMeses(hoy, 2, 31));
    const persona = sinNumeros(deuda.persona);
    if (!saldo) return [];
    if (deuda.clase === 'preste') return [`${persona} me debe ${formato(saldo, deuda.moneda)}`];
    return [`Le debo a ${persona} ${formato(saldo, deuda.moneda)}${cuota ? `, próxima cuota ${formato(cuota.monto, deuda.moneda)} el ${cuota.vence}` : ''}${deuda.tasaAnual ? `, al ${deuda.tasaAnual} % anual` : ''}`];
  };

  return [
    `Mis finanzas al ${new Intl.DateTimeFormat('es-CR', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${hoy}T00:00Z`))}`,
    ...seccion('Cómo leerlo', GUIA),
    ...seccion('Hoy', [
      `En el banco${cuentas.some(({ efectivo }) => efectivo) ? ' y en efectivo' : ''}: ${colones(r.banco)}`,
      `Comprometido: ${colones(r.comprometido)}`,
      `Apartado: ${colones(r.apartado)}`,
      `Disponible: ${colones(r.disponible)}`,
      r.margen < 0 ? `Me faltan para pagar a tiempo: ${colones(-r.margen)}` : `Sin riesgo: ${colones(r.margen)}`,
      `En total, cuentas y ahorros menos lo que debo: ${colones(patrimonio(estado, hoy).total)}`,
      `Debo: ${colones(debo)}`,
      `Me deben: ${colones(meDeben)}`,
      ...(config.tasaRef ? [`Dólar: ${colones(Math.round(config.tasaRef * 100))}`] : []),
      ...(porRevisar ? [`Movimientos por revisar: ${porRevisar}`] : []),
    ]),
    ...seccion('Próximas quincenas', r.quincenas.map((q) => `${q.fecha}: entra ${colones(q.entra)}, sale ${colones(q.comprometido)}, queda ${colones(q.queda)}`)),
    ...seccion(`Gasto de esta quincena por categoría (del ${periodo.desde} al ${periodo.hasta})`, porCategoria(estado, periodo.desde, hoy).categorias.map(({ id, monto, tipos }) => {
      const categoria = categoriasDe(estado.categorias).find((c) => c.id === id);
      const nombre = (tipo) => sinNumeros(id === DEUDAS ? nombreDeDeuda(estado, tipo.id) : categoria?.subtipos.find((s) => s.id === tipo.id)?.nombre) || 'sin tipo';
      const tope = topes.get(id);
      return `${id === DEUDAS ? 'Cuotas y préstamos' : sinNumeros(categoria?.nombre) || 'Sin categoría'}: ${colones(monto)}${tope === undefined ? '' : ` de un tope de ${colones(tope)}`} (${tipos.map((tipo) => `${nombre(tipo)} ${colones(tipo.monto)}`).join(', ')})`;
    })),
    ...seccion('Cuentas', abiertas(estado, hoy).filter(({ clase }) => clase === 'debito')
      .map((cuenta) => `${sinNumeros(cuenta.nombre)}: ${formato(saldoBanco(cuenta, movimientos, hoy), cuenta.moneda)}`)),
    ...seccion('Ahorros', ahorrosDe(estado).map((cuenta) => `${sinNumeros(cuenta.nombre)}: ${formato(ahorroDe(estado, cuenta, hoy).saldo, cuenta.moneda)}${
      cuenta.meta ? ` de una meta de ${formato(cuenta.meta.monto, cuenta.moneda)}${cuenta.meta.fecha ? ` para el ${cuenta.meta.fecha}` : ''}` : ''}${cuenta.vence ? `, vence el ${cuenta.vence}` : ''}`)),
    ...seccion('Tarjetas', abiertas(estado, hoy).filter(({ clase }) => clase === 'credito').flatMap(deTarjeta)),
    ...seccion('Préstamos', deudas.flatMap(dePrestamo)),
    ...seccion('Pagos fijos', enOrden(fijos).filter((fijo) => siguePagandose(fijo, cuentas)).map((fijo) => `${fijo.destinoId ? 'Traspaso a ' : ''}${sinNumeros(fijo.nombre)}: ${formato(fijo.monto, fijo.moneda)} el ${fijo.proximo}, ${cadaCuanto(fijo)}`)),
    ...seccion('Apartados', apartados.filter(({ estado: cual }) => ['activo', 'ahorro'].includes(cual))
      .map((a) => `${sinNumeros(a.nombre) || 'Apartado'}: ${formato(a.monto, a.moneda)}${a.estado === 'ahorro' ? ' en ahorro' : ''}`)),
    `Todos los movimientos, en CSV\n${aCSV(estado)}`,
  ].join('\n\n');
}

const tablasDe = (estado) => Object.fromEntries(TABLAS.map((tabla) => [tabla, tabla === 'config' ? [estado.config].filter(({ id }) => id) : estado[tabla]]));

function huella(texto) {
  let suma = 2166136261;
  for (let i = 0; i < texto.length; i += 1) suma = Math.imul(suma ^ texto.charCodeAt(i), 16777619);
  return suma >>> 0;
}

export function aCopia(estado, hoy) {
  const tablas = tablasDe(estado);
  return JSON.stringify({ app: APP, version: VERSION, fecha: hoy, huella: huella(JSON.stringify(tablas)), tablas });
}

export function paraVaciar(estado) {
  const cambios = Object.entries(tablasDe(estado)).filter(([, objetos]) => objetos.length)
    .map(([tabla, objetos]) => [tabla, tabla === 'config' ? [{ id: 'config', borrado: true }] : objetos.map((objeto) => ({ ...objeto, borrado: true }))]);
  return Object.fromEntries(cambios);
}

export function deCopia(texto) {
  let copia;
  try {
    copia = JSON.parse(texto);
  } catch {
    copia = null;
  }
  if (copia?.app === APP && copia.version > VERSION) throw new Error('Esta copia es de una versión más nueva de la app. Actualiza la app y vuelve a intentar.');
  if (copia?.app !== APP || huella(JSON.stringify(copia.tablas)) !== copia.huella) throw new Error('Este archivo está dañado o no es una copia de la app.');
  return copia;
}

function contenidoDe({ actualizado, ...objeto }) {
  return JSON.stringify(Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== '').sort()));
}

export function cambiosDeCopia(estado, { tablas }) {
  const cambios = {};
  let faltan = 0;
  let distintos = 0;
  for (const [tabla, objetos] of Object.entries(tablasDe(estado))) {
    const actuales = new Map(objetos.map((objeto) => [objeto.id, contenidoDe(objeto)]));
    const traidos = (tablas[tabla] ?? []).filter((objeto) => actuales.get(objeto.id) !== contenidoDe(objeto));
    if (!traidos.length) continue;
    cambios[tabla] = traidos;
    const nuevos = traidos.filter(({ id }) => !actuales.has(id)).length;
    faltan += nuevos;
    distintos += traidos.length - nuevos;
  }
  return { cambios, faltan, distintos };
}

export async function entregar(nombre, texto) {
  const archivo = new File([texto], nombre, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo] });
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    }
    return;
  }
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(archivo);
  enlace.download = nombre;
  enlace.click();
}
