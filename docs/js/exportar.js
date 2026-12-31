import { ahorroDe, ahorrosDe } from './ahorros.js';
import { DEUDAS, enCategorias, gastosDe, ingresosDe, inicioDe, nombreDeDeuda } from './analisis.js';
import { calendario } from './calendario.js';
import { TABLAS } from './datos.js';
import { cadaCuanto, categoriaDeFijo, comoLoCobran, enOrden, siguePagandose, totales, verDeuda } from './deudas.js';
import { aCRC, formato, tasaDel } from './dinero.js';
import { deDonde, eventosDe, fijosAlDia } from './eventos.js';
import { sumarMeses, venceDe } from './fechas.js';
import { abiertas, resumen, saldoBanco } from './motor.js';
import { entra, gastoDevuelto, partesDe } from './movimientos.js';
import { nombreDePeriodo, nombreDeTipo } from './pantallas/comunes.js';
import { patrimonio } from './patrimonio.js';
import { elegirPeriodo, periodosDe } from './periodos.js';
import { compromisosEsperados, gastosEsperados, ingresosEsperados, presupuestos, SALARIO, tiposDeIngreso } from './presupuesto.js';
import { proyectar } from './proyeccion.js';
import { categoriasDe } from './registro.js';
import { planesPorPagar, resumenTarjeta } from './tarjeta.js';
import { mesDe } from './ui.js';

const APP = 'finanzas';
const VERSION = 1;
const COLUMNAS = ['fecha', 'movimiento', 'efecto', 'monto', 'moneda', 'monto_cuenta', 'cuenta', 'destino', 'monto_destino', 'moneda_destino',
  'categoria', 'tipo', 'comercio', 'descripcion', 'persona', 'para', 'estado'];
const GUIA = [
  'Los montos del resumen usan punto para los miles y coma para los decimales. Los de la lista usan solo punto decimal.',
  'Mi quincena va de un día de pago al siguiente, y mi mes son dos quincenas: por eso diciembre empieza a fin de noviembre.',
  'Lo que está en dólares sale en las dos monedas. Lo que el banco pasa a colones usa el dólar del BAC; lo demás, el de mi último cambio.',
  'Una compra con tarjeta de crédito es gasto el día de la compra. El pago de la tarjeta es un traspaso entre mis cuentas, no otro gasto.',
  'En el gasto por categoría, las cuotas de tasa cero y los préstamos cuentan el día en que los pago, en Cuotas y préstamos.',
  'El tope es mi presupuesto de esta quincena, de un día de pago al siguiente, y ya incluye los pagos fijos de cada categoría. Las deudas no lo gastan.',
  'Una fecha importante es algo que se viene y ya le puse presupuesto. Sus compras lo bajan y no gastan el tope de su categoría. En la lista, "para" dice de cuál fecha es.',
  'Un pago fijo también baja con lo que pagué antes por su cuenta: sale solo lo que falta. En la lista, "para" dice de cuál pago es, y tampoco gasta el tope de su categoría.',
  'De paso es dinero que entra y sale sin ser mío: no es gasto ni ingreso.',
  'Los ahorros son cuentas aparte: no cuentan en el banco ni en lo que puedo gastar, y pasar plata ahí no es un gasto.',
  'Una devolución baja el gasto que me devolvieron: no es ingreso. Un movimiento dividido sale en una fila por cada parte.',
  'Comprometido es lo que ya debo separar: las compras y las cuotas de la tarjeta hasta el corte abierto, y los otros pagos que vencen antes de la próxima quincena.',
  'Puedo gastar es lo máximo sin quedar corto: cuenta las quincenas que faltan y cada pago en su fecha. No resta los topes de mis gastos del día a día.',
  'En la lista, "sin cuenta" no mueve ningún saldo y "por revisar" todavía no está confirmado.',
];

export const sinNumeros = (texto = '') => texto.replace(/\d(?:[\s.\-/]*\d){3,}/g, '····');
const enCSV = (monto) => (monto === undefined ? '' : (monto / 100).toFixed(2));

function libre(texto) {
  const limpio = sinNumeros(texto);
  return /^[=+\-@\t\r]/.test(limpio) ? `'${limpio}` : limpio;
}

export function aCSV({ cuentas, movimientos, categorias, deudas, apartados = [], fijos = [] }) {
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
        libre(m.comercio), libre(m.descripcion || m.concepto), libre(buscar(deudas, m.deudaId)?.persona), libre(deDonde({ apartados, fijos }, m.apartadoId)?.nombre),
        m.estado === 'por_revisar' ? 'por revisar' : 'listo',
      ];
    });
  return [COLUMNAS, ...filas].map((fila) => fila.map((celda = '') => (/[",\n\r]/.test(celda) ? `"${celda.replaceAll('"', '""')}"` : celda)).join(',')).join('\n');
}

const conDetalle = (texto, detalles) => [texto, ...detalles].join('\n  - ');
const seccion = (titulo, lineas) => {
  const suyas = lineas.filter(Boolean);
  return suyas.length ? [`## ${titulo}\n${suyas.map((linea) => `- ${linea}`).join('\n')}`] : [];
};
const colones = (monto) => formato(monto, 'CRC');
const sumar = (lista) => lista.reduce((total, { monto }) => total + monto, 0);

function enPalabras({ monto, dias, alMes }) {
  if (alMes) return `${colones(monto)} una vez al mes, en la quincena ${alMes === 15 ? 'del 15' : 'de fin de mes'}`;
  return `${colones(monto)} ${dias ? 'por cada día que toca' : 'cada quincena'}`;
}

function comoVa({ tope, gastado, porPagar, queda, dias, precio }) {
  return [
    tope ? `tope ${colones(tope)}${dias ? ` (${dias} días de ${colones(precio)})` : ''}` : 'sin tope', `gastado ${colones(gastado)}`,
    porPagar > 0 && `falta pagar ${colones(porPagar)}`, queda !== undefined && (queda < 0 ? `me pasé por ${colones(-queda)}` : `quedan ${colones(queda)}`),
  ].filter(Boolean).join(', ');
}

export function resumenTexto(estado, hoy) {
  const { cuentas, movimientos, planes, deudas, apartados, dolar, config } = estado;
  const r = resumen(estado, hoy);
  const { debo, meDeben } = totales(estado, hoy);
  const todas = categoriasDe(estado.categorias);
  const quincena = elegirPeriodo(estado, 'quincena', undefined, hoy).periodo;
  const mes = elegirPeriodo(estado, 'mes', undefined, hoy).periodo;
  const topes = new Map(presupuestos(estado, quincena, hoy).categorias.map(({ id, tope }) => [id, tope]));
  const porRevisar = movimientos.filter(({ estado: cual }) => cual === 'por_revisar').length;
  const delBAC = tasaDel(dolar, hoy);
  const dejar = [['ideal', config.quincena?.ideal], ['mínimo', config.quincena?.minimo]].filter(([, monto]) => monto !== undefined);
  const activas = abiertas(estado, hoy);

  const enAmbas = (monto, moneda, tasa = config.tasaRef) => (moneda === 'USD'
    ? `${formato(monto, 'USD')}${tasa ? ` (${colones(aCRC(monto, 'USD', tasa))})` : ''}`
    : colones(monto));
  const cobrado = (monto, moneda, tasa) => (tasa ? `${colones(monto)} (${formato(Math.round(monto / tasa), 'USD')})` : enAmbas(monto, moneda));
  const nombreDe = (id) => (id === DEUDAS ? 'Cuotas y préstamos' : sinNumeros(todas.find((c) => c.id === id)?.nombre) || 'Sin categoría');
  const tipoDe = (id, tipo) => sinNumeros(id === DEUDAS ? nombreDeDeuda(estado, tipo) : todas.find((c) => c.id === id)?.subtipos.find((s) => s.id === tipo)?.nombre) || 'sin tipo';
  const deuda = (id) => sinNumeros(nombreDeDeuda(estado, id));
  const gastosPorCategoria = (categorias, conTope) => categorias.map(({ id, monto, tipos }) => {
    const tope = conTope?.get(id);
    return `${nombreDe(id)}: ${colones(monto)}${tope === undefined ? '' : ` de un tope de ${colones(tope)}`} (${tipos.map((tipo) => `${tipoDe(id, tipo.id)} ${colones(tipo.monto)}`).join(', ')})`;
  });

  const separado = r.separado.map(({ clase, nombre, vence, monto, compras, planes: cuotas }) => (clase === 'tarjeta'
    ? `Tarjeta ${sinNumeros(nombre)}, se paga el ${vence}: ${colones(monto)} (${[compras > 0 && `compras ${colones(compras)}`, ...cuotas.map((cuota) => `cuota de ${deuda(cuota.id)} ${colones(cuota.monto)}`)].filter(Boolean).join(', ')})`
    : `${{ cuota: 'Cuota de ', aporte: 'Traspaso a ', fijo: 'Pago fijo ', evento: 'Para ' }[clase]}${sinNumeros(nombre)}, ${clase === 'evento' ? 'el' : 'vence el'} ${vence}: ${colones(monto)}`));

  const entradas = ingresosDe(estado, inicioDe(estado, hoy), hoy);
  const salidas = gastosDe(estado, inicioDe(estado, hoy), hoy);
  const gastadoEn = ({ desde, hasta }) => salidas.filter(({ fecha }) => fecha >= desde && fecha <= hasta);
  const cadaQuincena = periodosDe(estado, 'quincena', hoy).map(({ desde, hasta }) => {
    const suma = (lista) => colones(sumar(lista.filter(({ fecha }) => fecha >= desde && fecha <= hasta)));
    return `Del ${desde} al ${hasta}: entró ${suma(entradas)}, salió ${suma(salidas)}`;
  });

  const presupuesto = (nombre, periodo) => {
    const entra = ingresosEsperados(estado, periodo, hoy);
    const gastos = gastosEsperados(estado, periodo, hoy);
    const { cuotas, ahorros, fechas, tope } = compromisosEsperados(estado, periodo, hoy);
    const sale = gastos.tope + tope;
    const pagos = (lista) => lista.filter(({ enPeriodo }) => enPeriodo).map(({ nombre: suyo, numero, plazo, monto, moneda, tasa, falta, vence }) => (
      `${sinNumeros(suyo)}${numero ? `, cuota ${numero} de ${plazo}` : ''}: ${cobrado(monto, moneda, tasa)}, ${falta > 0 ? `vence el ${vence}` : 'ya pagada'}`));
    return seccion(`Mi presupuesto de ${nombre} (del ${periodo.desde} al ${periodo.hasta})`, [
      `Entra ${colones(entra.tope)}, sale ${colones(sale)}, ${entra.tope < sale ? 'me falta' : 'me queda'} ${colones(Math.abs(entra.tope - sale))}`,
      ...gastos.categorias.map(({ id, tipos, ...suyo }) => {
        const [quietos, activos] = [true, false].map((quieto) => tipos.filter(({ tope, gastado, porPagar }) => !(tope || gastado || porPagar) === quieto));
        return conDetalle(`${nombreDe(id)}: ${comoVa(suyo)}`, [
          ...activos.map((tipo) => `${tipoDe(id, tipo.id)}: ${comoVa(tipo)}`), ...(quietos.length ? [`Sin tope ni gasto: ${quietos.map((tipo) => tipoDe(id, tipo.id)).join(', ')}`] : []),
        ]);
      }),
      gastos.fijos + gastos.porPagar > 0 && `Pagos fijos sin categoría: gastado ${colones(gastos.fijos)}, falta pagar ${colones(gastos.porPagar)}`,
      pagos(cuotas).length > 0 && conDetalle('Cuotas y préstamos', pagos(cuotas)),
      pagos(ahorros).length > 0 && conDetalle('Ahorro', pagos(ahorros)),
      fechas.length > 0 && conDetalle('Fechas importantes', fechas.map(({ nombre: suyo, gastado, falta }) => `${sinNumeros(suyo)}: gastado ${colones(gastado)}, falta ${colones(falta)}`)),
    ]);
  };

  const deTarjeta = (cuenta) => {
    const datos = { cuenta, movimientos, planes, hoy, tasa: config.tasaRef, dolar };
    const { cortes, cupo, flotante } = resumenTarjeta(datos);
    const deCorte = ({ pendiente, corte, vence }) => Object.entries(pendiente).filter(([, monto]) => monto).map(([moneda, monto]) => `${enAmbas(monto, moneda)} vence el ${vence}, del corte del ${corte}`);
    const sinProcesar = Object.entries(flotante).filter(([, monto]) => monto).map(([moneda, monto]) => enAmbas(monto, moneda));
    return conDetalle([
      `${sinNumeros(cuenta.nombre)}: corta el ${cuenta.diaCorte}, se paga el ${cuenta.diaPago}`, cuenta.limite && `límite ${formato(cuenta.limite.monto, cuenta.limite.moneda)}`,
      Number.isFinite(cupo) && `cupo disponible ${formato(cupo, cuenta.limite.moneda)}`,
    ].filter(Boolean).join(', '), [
      ...cortes.flatMap(deCorte),
      ...(sinProcesar.length ? [`Sin procesar todavía por el banco: ${sinProcesar.join(' y ')} (ya incluido arriba)`] : []),
      ...planesPorPagar(datos).filter(({ saldo }) => saldo).map(({ id, saldo, moneda, tasa, restantes, cuotas }) => `Tasa cero de ${deuda(id)}: debo ${cobrado(saldo, moneda, tasa)}, cuota de ${cobrado(cuotas[0].monto, moneda, cuotas[0].tasa)}, faltan ${
        restantes} de ${planes.find((p) => p.id === id).plazo} cuotas, sin intereses, termino en ${mesDe(venceDe(cuotas.at(-1).corte, cuenta.diaPago))} (ya incluido arriba)`),
    ]);
  };

  const dePrestamo = ({ persona, clase, moneda, cuota, diaPago, tasaAnual, ...suya }) => {
    const { saldo, cuotas: [proxima] } = verDeuda({ persona, clase, moneda, cuota, diaPago, tasaAnual, ...suya }, movimientos, hoy, sumarMeses(hoy, 2, 31));
    const nombre = sinNumeros(persona);
    if (!saldo) return [];
    if (clase === 'preste') return [`${nombre} me debe ${enAmbas(saldo, moneda)}`];
    const debe = `Le debo a ${nombre} ${enAmbas(saldo, moneda)}`;
    const interes = tasaAnual ? `, al ${tasaAnual} % anual` : '';
    if (!proxima || saldo < 0) return [`${debe}${interes}, sin cuota fija: no tiene fecha para terminar`];
    const final = proyectar({ saldo, tasaAnual, cuota });
    return [`${debe}, cuota de ${enAmbas(cuota, moneda)} cada mes, la próxima el ${proxima.vence}${interes}, ${final
      ? `faltan ${final.meses} cuotas, termino en ${mesDe(sumarMeses(proxima.vence, final.meses - 1, diaPago))}${final.intereses ? `, con ${enAmbas(final.intereses, moneda)} de intereses` : ''}`
      : 'con esa cuota no termino de pagarlo'}`];
  };

  const deFijo = (fijo) => {
    const { monto, moneda, tasa } = comoLoCobran(fijo, dolar, fijo.proximo);
    const { categoriaId, subtipoId } = categoriaDeFijo(fijo, movimientos);
    return [
      `${fijo.destinoId ? 'Traspaso a ' : ''}${sinNumeros(fijo.nombre)}: ${cobrado(monto, moneda, tasa)} el ${fijo.proximo}`, cadaCuanto(fijo),
      !fijo.destinoId && (categoriaId ? `va en ${nombreDe(categoriaId)}${subtipoId ? `, ${tipoDe(categoriaId, subtipoId)}` : ''}` : 'sin categoría'), fijo.automatico && 'se cobra solo',
      fijo.lleva && `ya llevo ${enAmbas(fijo.lleva, fijo.moneda)} de ${enAmbas(fijo.monto, fijo.moneda)}`,
    ].filter(Boolean).join(', ');
  };

  const deAhorro = (cuenta) => {
    const { saldo, aporte, llega } = ahorroDe(estado, cuenta, hoy);
    const { nombre, moneda, meta, vence, tasaAnual } = cuenta;
    return [
      `${sinNumeros(nombre)}: ${enAmbas(saldo, moneda)}${meta ? ` de una meta de ${enAmbas(meta.monto, moneda)}${meta.fecha ? ` para el ${meta.fecha}` : ''}` : ''}`,
      vence && `vence el ${vence}`, tasaAnual && `gana ${tasaAnual} % anual`, aporte && `le paso ${enAmbas(aporte.monto, moneda)} ${cadaCuanto(aporte)}`, llega && `llego a la meta en ${mesDe(llega)}`,
    ].filter(Boolean).join(', ');
  };

  const deFecha = ({ nombre, fecha, monto, moneda, gastado, queda }) => `${sinNumeros(nombre)}, el ${fecha}: presupuesto ${enAmbas(monto, moneda)}, ${
    fecha < hoy ? `gasté ${colones(gastado)}` : `llevo ${colones(gastado)}, me quedan ${colones(queda)}`}`;

  const QUE_VIENE = { evento: 'para', quincena: 'entra', tarjeta: 'pago de', cuota: 'cuota de', fijo: 'pago fijo', aporte: 'traspaso a', objetivo: 'vence el objetivo' };

  return [
    `# Mis finanzas al ${new Intl.DateTimeFormat('es-CR', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${hoy}T00:00Z`))}`,
    ...seccion('Cómo leerlo', GUIA),
    ...seccion('Hoy', [
      `En el banco${cuentas.some(({ efectivo }) => efectivo) ? ' y en efectivo' : ''}: ${colones(r.banco)}`,
      conDetalle(`Comprometido: ${colones(r.comprometido)}`, separado),
      `Apartado: ${colones(r.apartado)}`,
      `Si pago hoy todo lo comprometido me queda: ${colones(r.disponible)}`,
      r.margen < 0 ? `Me faltan para pagar a tiempo: ${colones(-r.margen)}` : `Puedo gastar: ${colones(r.margen)}`,
      `En total, cuentas y ahorros menos lo que debo: ${colones(patrimonio(estado, hoy).total)}`,
      `Debo: ${colones(debo)}`,
      `Me deben: ${colones(meDeben)}`,
      config.tasaRef && `Dólar: ${colones(Math.round(config.tasaRef * 100))}`,
      delBAC && `Dólar del BAC el ${delBAC.id}: compra ${colones(Math.round(delBAC.compra * 100))}, venta ${colones(Math.round(delBAC.venta * 100))}`,
      porRevisar > 0 && `Movimientos por revisar: ${porRevisar}`,
    ]),
    ...seccion('Cuentas', activas.filter(({ clase }) => clase === 'debito').map((cuenta) => `${sinNumeros(cuenta.nombre)}: ${enAmbas(saldoBanco(cuenta, movimientos, hoy), cuenta.moneda)}`)),
    ...seccion('Lo que me entra', [
      config.quincena && `Salario: ${enAmbas(config.quincena.monto, config.quincena.moneda)} cada quincena, el 15 y el último día del mes, o el día hábil anterior`,
      dejar.length > 0 && `Quiero que me quede al final de cada quincena: ${dejar.map(([cual, monto]) => `${cual} ${enAmbas(monto, config.quincena.moneda)}`).join(', ')}`,
      ...tiposDeIngreso(estado).filter(({ id, presupuesto: suyo }) => id !== SALARIO && suyo).map(({ nombre, presupuesto: suyo }) => `${sinNumeros(nombre)}: ${enPalabras(suyo)}`),
      cadaQuincena.length > 0 && conDetalle('Lo que entró y salió en cada quincena', cadaQuincena),
    ]),
    ...presupuesto('esta quincena', quincena),
    ...presupuesto('este mes', mes),
    ...seccion(`Gasto de esta quincena por categoría (del ${quincena.desde} al ${quincena.hasta})`, gastosPorCategoria(enCategorias(gastadoEn(quincena)).categorias, topes)),
    ...seccion('En qué gasto cada mes', periodosDe(estado, 'mes', hoy).map((periodo) => {
      const { total, categorias } = enCategorias(gastadoEn(periodo));
      return conDetalle(`${nombreDePeriodo('mes', periodo)} (del ${periodo.desde} al ${periodo.hasta}): ${colones(total)}`, gastosPorCategoria(categorias));
    })),
    ...seccion('Tarjetas', activas.filter(({ clase }) => clase === 'credito').map(deTarjeta)),
    ...seccion('Préstamos', deudas.flatMap(dePrestamo)),
    ...seccion('Pagos fijos', enOrden(fijosAlDia(estado, hoy)).filter((fijo) => siguePagandose(fijo, cuentas)).map(deFijo)),
    ...seccion('Ahorros', ahorrosDe(estado).map(deAhorro)),
    ...seccion('Apartados', apartados.filter(({ estado: cual, fecha }) => ['activo', 'ahorro'].includes(cual) && !fecha)
      .map((a) => `${sinNumeros(a.nombre) || 'Apartado'}: ${enAmbas(a.monto, a.moneda)}${a.estado === 'ahorro' ? ' en ahorro' : ''}`)),
    ...seccion('Fechas importantes', eventosDe(estado, hoy).map(deFecha)),
    ...seccion('Lo que viene', calendario(estado, hoy).proximos.map(({ fecha, clase, nombre, monto, queda }) => (
      `${fecha}: ${QUE_VIENE[clase]} ${clase === 'quincena' ? 'mi quincena' : sinNumeros(nombre)}${monto === undefined ? '' : ` ${colones(Math.abs(monto))}, en el banco quedan ${colones(queda)}`}`))),
    ...seccion('Próximas quincenas', r.quincenas.map((q) => `${q.fecha}: entra ${colones(q.entra)}, sale ${colones(q.comprometido)}, queda ${colones(q.queda)}`)),
    `## Todos los movimientos, en CSV\n${aCSV(estado)}`,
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
