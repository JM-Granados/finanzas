import { quincenasPendientes } from './cuadre.js';
import { avanzar, deudasPara, esPrestamo, movimientosDe, usarApartado, verDeuda } from './deudas.js';
import { aCentimos, aCRC, tasaDel } from './dinero.js';
import { alDia } from './eventos.js';
import { corteDe, sumarDias, sumarMeses, venceDe } from './fechas.js';
import { asignacionInicial, enCero, resumen } from './motor.js';
import { esAutomatico, partesDe } from './movimientos.js';
import { cobradaEnColones, sinProcesar } from './tarjeta.js';

export const slug = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const INICIALES = [
  ['Transporte', 'Uber', 'DiDi', 'inDrive', 'Bus', 'Gasolina'],
  ['Comida', 'Supermercado', 'Restaurante', 'Uber Eats', 'Antojos'],
  ['Casa', 'Alquiler', 'Servicios', 'Internet'],
  ['Compras', 'Ropa', 'Deportes', 'Electrónica', 'Hogar'],
  ['Salud', 'Farmacia', 'Citas'],
  ['Entretenimiento', 'Suscripciones', 'Salidas'],
  ['Finanzas', 'Intereses', 'Comisiones'],
  ['Ingresos', 'Quincena', 'Extra'],
].map(([nombre, ...tipos]) => ({ id: slug(nombre), nombre, subtipos: tipos.map((tipo) => ({ id: slug(tipo), nombre: tipo })) }));

export const categoriasDe = (guardadas) => (guardadas.length ? guardadas : INICIALES);

const COMERCIOS_CONOCIDOS = {
  transporte: 'DiDi, inDrive, Quick Pass, Parqueo, Dekra',
  'transporte/gasolina': 'Servicentro, Gasolinera, Estación de Servicio',
  comida: 'Rappi, PedidosYa',
  'comida/supermercado': 'Supermercado, Mini Super, Minisuper, Pulpería, Abastecedor, Walmart, Maxi Palí, Palí, Más x Menos, Masxmenos, Auto Mercado, Automercado, Fresh Market, Perimercado, Perimercados, Megasuper, Mega Super, Super Compro, PriceSmart, Price Smart, AM PM, AMPM, Vindi, Carnicería, Verdulería, Panadería',
  'comida/restaurante': "Restaurante, Soda, Pizzería, Marisquería, McDonalds, McDonald's, Burger King, KFC, Taco Bell, Pizza Hut, Subway, Wendys, Wendy's, Papa Johns, Papa John's, Dominos, Domino's, Little Caesars, Quiznos, Rostipollos, Spoon",
  'comida/antojos': 'Heladería, Starbucks, Pops, Dunkin, Krispy Kreme, Cinnabon, Musmanni',
  'casa/servicios': 'Kolbi, CNFL, ESPH, Jasec',
  'casa/internet': 'Tigo, Telecable, Cabletica',
  compras: 'Amazon, AMZN, Temu, AliExpress, Pequeño Mundo, Librería',
  'compras/ropa': 'Zapatería, Shein, Zara, Pull&Bear, Bershka, Stradivarius, Old Navy, Forever 21, Ekono, Crocs, Payless',
  'compras/deportes': 'Decathlon, Extremos, Nike, Adidas',
  'compras/electronica': 'Gollo, La Curacao, Extreme Tech',
  'compras/hogar': 'Ferretería, EPA, Construplaza, El Lagar, Novex, Cemaco',
  'salud/farmacia': 'Farmacia, Farmacias, Fischel, Farmavalue',
  'salud/citas': 'Clínica Bíblica, Hospital CIMA, Hospital Metropolitano',
  entretenimiento: 'PlayStation, Xbox, Nintendo, Steam',
  'entretenimiento/suscripciones': 'Uber One, Uber Pass, Netflix, Spotify, Disney Plus, HBO, Paramount, Crunchyroll, YouTube, Google One, Apple.com/bill, iCloud, Prime Video, Amazon Prime, ChatGPT, OpenAI, Anthropic, Claude.ai, Canva, Duolingo',
  'entretenimiento/salidas': 'Cinépolis, Cinemark, Nova Cinemas, CCM Cinemas',
};

export function reglasIniciales({ cuentas, categorias, config }) {
  if (cuentas.some(({ clase }) => clase !== 'ahorro') || config.reglasCategoria) return {};
  const reglas = Object.entries(COMERCIOS_CONOCIDOS).flatMap(([lugar, nombres]) => {
    const [categoriaId, tipo] = lugar.split('/');
    const categoria = categoriasDe(categorias).find(({ id }) => id === categoriaId);
    const subtipoId = categoria?.subtipos.find(({ id }) => id === tipo)?.id;
    return categoria ? nombres.split(', ').map((nombre) => [nombre, sinVacios({ categoriaId, subtipoId })]) : [];
  });
  return { config: [{ ...config, id: 'config', reglasCategoria: Object.fromEntries(reglas) }] };
}

export function leerMonto(texto) {
  let limpio = texto.trim();
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(limpio) || /^\d+,\d{1,2}$/.test(limpio)) {
    limpio = limpio.replaceAll('.', '').replace(',', '.');
  }
  return aCentimos(limpio);
}

export function exigir(condicion, mensaje) {
  if (!condicion) throw new Error(mensaje);
}

const sinVacios = (objeto) => Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== undefined && valor !== ''));

const DE_PASO = { gasto: 'de_paso_salida', ingreso: 'de_paso_entrada' };
export const tiposDeParte = (tipo) => [tipo, DE_PASO[tipo]];

const PLAZO = 'El plazo va de 2 a 120 cuotas.';
const esPlazo = (plazo) => Number.isInteger(plazo) && plazo >= 2 && plazo <= 120;

function quincenaDe(estado, { subtipoId, monto, moneda, fecha }) {
  const { quincena } = estado.config;
  const esSueldo = subtipoId ? subtipoId === 'quincena' : monto === quincena?.monto && moneda === quincena.moneda;
  if (!esSueldo) return undefined;
  const dia = fecha.slice(0, 10);
  return quincenasPendientes(estado, sumarDias(dia, 7)).find((pago) => pago >= sumarDias(dia, -14));
}

export function movimientoDesde(estado, datos, hoy) {
  const { tipo, fecha, monto, moneda, cuentaId, destinoId, montoCuenta, categoriaId, subtipoId, descripcion, cuotas = 0, planId } = datos;
  const cuenta = estado.cuentas.find(({ id }) => id === cuentaId);
  exigir(cuenta, 'Elige una cuenta.');
  exigir(monto > 0, 'Escribe un monto mayor que cero.');
  exigir(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(fecha), 'Elige la fecha.');
  const previo = estado.movimientos.find(({ id }) => id === datos.id) ?? {};
  const { partes, devuelveId, apartadoId } = { ...previo, ...datos };
  exigir(!partes || (partes.every((parte) => tiposDeParte(tipo).includes(parte.tipo)) && partes.reduce((total, parte) => total + parte.monto, 0) === monto),
    'Este movimiento está dividido. Quita la división para cambiar el monto o el tipo.');
  const mismaCompra = previo.cuentaId === cuentaId && previo.fecha?.slice(0, 10) === fecha.slice(0, 10);
  const movimiento = {
    id: previo.id ?? crypto.randomUUID(),
    origen: previo.origen ?? 'manual',
    comercio: previo.comercio ?? datos.comercio,
    concepto: previo.concepto,
    quincena: tipo === 'ingreso' ? previo.quincena ?? quincenaDe(estado, datos) : undefined,
    deudaId: esPrestamo({ tipo }) ? previo.deudaId : undefined,
    interes: esPrestamo({ tipo }) ? previo.interes : undefined,
    extra: esPrestamo({ tipo }) && datos.extra ? true : undefined,
    fijoId: previo.fijoId,
    directo: previo.directo,
    automatico: previo.automatico,
    ultimos4: previo.ultimos4,
    partes,
    devuelveId: tipo === 'ingreso' ? devuelveId : undefined,
    apartadoId: (tipo === 'gasto' && apartadoId) || undefined,
    corte: mismaCompra ? previo.corte : undefined,
    fechaCargo: mismaCompra && !(sinProcesar(previo) && (tipo !== 'gasto' || cuotas)) ? previo.fechaCargo : undefined,
    editado: previo.id ? true : undefined,
    estado: 'ok',
    tipo, fecha, monto, moneda, cuentaId, categoriaId, subtipoId, descripcion,
  };
  const planes = [];
  const plan = previo.tipo === 'gasto' && estado.planes.find(({ id }) => id === previo.planId);

  if (tipo === 'traslado') {
    const destino = estado.cuentas.find(({ id }) => id === destinoId);
    exigir(destino && destino !== cuenta, 'Elige la cuenta de destino.');
    movimiento.destinoId = destinoId;
    if (planId) {
      const abonado = estado.planes.find(({ id }) => id === planId);
      exigir(abonado?.cuentaId === destinoId, 'Esa compra a cuotas es de otra tarjeta.');
      exigir(abonado.moneda === moneda, `Esa compra está en ${abonado.moneda === 'USD' ? 'dólares' : 'colones'}: escribe el abono en esa moneda.`);
      movimiento.planId = planId;
    }
    if (moneda !== cuenta.moneda && cuenta.clase !== 'credito') {
      exigir(montoCuenta > 0, `Escribe cuánto salió en ${cuenta.moneda}.`);
      Object.assign(movimiento, { monto: montoCuenta, moneda: cuenta.moneda, ...(destino.moneda !== cuenta.moneda && { montoDestino: monto, monedaDestino: moneda }) });
    } else if (destino.clase !== 'credito' && destino.moneda !== moneda) {
      exigir(montoCuenta > 0, `Escribe cuánto entró en ${destino.moneda}.`);
      Object.assign(movimiento, { montoDestino: montoCuenta, monedaDestino: destino.moneda });
    }
  } else if (cuenta.clase !== 'credito') {
    if (moneda !== cuenta.moneda) {
      exigir(montoCuenta > 0, `Escribe cuánto fue en ${cuenta.moneda}.`);
      movimiento.montoCuenta = montoCuenta;
    }
  } else if (tipo === 'gasto') {
    const cobrado = moneda === 'USD' && montoCuenta > 0 ? { monto: montoCuenta, moneda: 'CRC' } : { monto, moneda };
    exigir(cuotas === 0 || esPlazo(cuotas), PLAZO);
    exigir(!cuotas || !partes, 'Una compra dividida no puede ir a cuotas. Quita la división primero.');
    if (plan) {
      exigir(moneda === plan.moneda || !estado.movimientos.some((m) => m.tipo === 'traslado' && m.planId === plan.id), 'Esta compra ya tiene abonos. Elimínalos antes de cambiar la moneda.');
      movimiento.planId = plan.id;
      planes.push({ ...plan, total: monto, moneda, cuentaId, primerCorte: mismaCompra ? plan.primerCorte : corteDe(fecha, cuenta.diaCorte) });
    } else if (cuotas) {
      movimiento.planId = crypto.randomUUID();
      planes.push(sinVacios({
        id: movimiento.planId, cuentaId, comercio: movimiento.comercio || descripcion, total: monto, moneda,
        plazo: cuotas, primerCorte: movimiento.corte ?? corteDe(movimiento.fechaCargo ?? fecha, cuenta.diaCorte), cuotasPagadas: 0,
      }));
    } else {
      movimiento.montoCuenta = cobrado.moneda === moneda ? undefined : montoCuenta;
      const igual = mismaCompra && previo.monto === monto && previo.moneda === moneda && previo.montoCuenta === movimiento.montoCuenta && fuentes(previo) === fuentes(movimiento);
      movimiento.asignacion = igual && previo.asignacion ? previo.asignacion : asignar(estado, cuenta, { ...movimiento, ...cobrado, montoCuenta: undefined }, hoy);
    }
  }
  if (plan && !planes.length) planes.push({ ...plan, borrado: true });
  return planes.length ? { movimientos: [sinVacios(movimiento)], planes } : { movimientos: [sinVacios(movimiento)] };
}

const fuentes = (m) => partesDe(m).map(({ apartadoId }) => apartadoId).filter(Boolean).join();

function asignar(estado, cuenta, { cuentaId, ...m }, hoy) {
  const { id, fecha, monto, moneda } = m;
  const sinEste = { ...estado, movimientos: [...estado.movimientos.filter((otro) => otro.id !== id), m] };
  const { disponible, quincenas } = resumen(sinEste, hoy);
  const tasa = estado.config.tasaRef;
  if (moneda === 'USD') aCRC(1, 'USD', tasa);
  return asignacionInicial({
    monto,
    disponible: moneda === 'USD' ? Math.floor(disponible / tasa) : disponible,
    hoy,
    vence: venceDe(corteDe(fecha, cuenta.diaCorte), cuenta.diaPago),
    pagos: quincenas.map((q) => q.fecha),
  });
}

export function borrarMovimiento(estado, id) {
  const { movimientos, planes, fijos = [] } = estado;
  const movimiento = movimientos.find((m) => m.id === id);
  const cambios = { movimientos: [{ ...movimiento, borrado: true }] };
  const plan = movimiento.tipo === 'gasto' && planes.find((p) => p.id === movimiento.planId);
  if (plan) cambios.planes = [{ ...plan, borrado: true }];
  const fijo = !esAutomatico(movimiento) && fijos.find((f) => f.id === movimiento.fijoId);
  if (fijo && quedaSinPagar(fijo, movimiento, movimientos)) cambios.fijos = [sinPagar(estado, fijo)];
  return cambios;
}

function sinPagar(estado, fijo) {
  const [anterior, ...cubiertos] = [-1, -4, -3, -2].map((veces) => avanzar(fijo, veces));
  return cubiertos.find((suyo) => alDia(estado, suyo, '9999-12-31').proximo >= anterior.proximo) ?? anterior;
}

function quedaSinPagar(fijo, borrado, movimientos) {
  const ultimo = movimientos.filter((m) => m.fijoId === fijo.id && m.estado !== 'ignorado').map(({ fecha }) => fecha).sort().at(-1);
  if (!ultimo || ultimo <= borrado.fecha) return true;
  const [tocaba, antes] = [-1, -2].map((veces) => Date.parse(avanzar(fijo, veces).proximo));
  return Date.parse(ultimo.slice(0, 10)) < (tocaba + antes) / 2;
}

export function quincenaEscrita(datos, cuenta) {
  const [monto, ideal, minimo] = [datos.quincena, datos.ideal, datos.minimo].map((texto) => (texto.trim() ? leerMonto(texto) : undefined));
  if (monto === undefined) {
    exigir(ideal === undefined && minimo === undefined, 'Escribe primero tu quincena, o deja vacíos lo ideal y lo mínimo.');
    return undefined;
  }
  exigir(cuenta, 'Primero agrega una cuenta de débito.');
  exigir(!(minimo > ideal), 'Lo mínimo no puede ser más que lo ideal.');
  return { monto, moneda: cuenta.moneda, cuentaId: cuenta.id, ...(ideal !== undefined && { ideal }), ...(minimo !== undefined && { minimo }) };
}

export function quincenaConfirmada({ config }, fecha, momento) {
  const { monto, moneda, cuentaId } = config.quincena;
  return {
    id: crypto.randomUUID(), tipo: 'ingreso', fecha: momento, monto, moneda, cuentaId, quincena: fecha,
    categoriaId: 'ingresos', subtipoId: 'quincena', estado: 'ok', origen: 'manual',
  };
}

const opcional = (texto) => (texto?.trim() ? leerMonto(texto) : 0);

function leerDigitos(texto) {
  const digitos = texto.replace(/\D/g, '');
  exigir(digitos.length % 4 === 0, 'Los últimos dígitos van en grupos de 4 dígitos.');
  return digitos.match(/\d{4}/g) ?? [];
}

function leerTasa(texto) {
  const tasa = texto?.trim() ? Number(texto.trim().replace(',', '.')) : 0;
  exigir(tasa >= 0 && tasa <= 100, 'La tasa va de 0 a 100.');
  return tasa;
}

export const cuentaEnUso = ({ movimientos, fijos, planes, config }, id) => config.quincena?.cuentaId === id
  || [...movimientos, ...fijos, ...planes].some(({ cuentaId, destinoId }) => cuentaId === id || destinoId === id);

export function porQueNoCierra(estado, cuenta, hoy) {
  const { fijos, config } = estado;
  if (config.quincena?.cuentaId === cuenta.id) return 'Aquí entra tu quincena. Cámbiala de cuenta primero.';
  const fijo = fijos.find(({ cuentaId, destinoId }) => [cuentaId, destinoId].includes(cuenta.id));
  if (fijo) return `La usa el pago fijo ${fijo.nombre}. Cámbialo primero.`;
  if (enCero(estado, cuenta, hoy)) return undefined;
  return cuenta.clase === 'credito' ? 'Todavía debes algo o tienes saldo a favor en ella.' : 'Déjala en cero primero: pasa lo que tiene a otra cuenta.';
}

export const deudaInicialDe = ({ deudaInicial = [], fechaInicial, diaCorte } = {}, cual, moneda) => deudaInicial
  .find((deuda) => deuda.moneda === moneda && (deuda.corte === corteDe(fechaInicial, diaCorte)) === (cual === 'abierto'))?.monto;

export function cuentaDesde(datos, previa, momento) {
  const nombre = datos.nombre.trim();
  exigir(nombre, 'Escribe el nombre.');
  const base = { ...previa, nombre, clase: datos.clase, fechaInicial: previa?.fechaInicial ?? momento };
  const moneda = datos.moneda ?? previa?.moneda;
  if (datos.clase === 'efectivo') return { ...base, clase: 'debito', efectivo: true, moneda, saldoInicial: leerMonto(datos.saldo) };
  if (datos.ultimos4 !== undefined) base.ultimos4 = leerDigitos(datos.ultimos4);
  if (datos.clase === 'debito') {
    return { ...base, moneda, saldoInicial: leerMonto(datos.saldo) };
  }
  if (datos.clase === 'ahorro') {
    const { meta, tasaAnual, ...ahorro } = base;
    const monto = opcional(datos.meta);
    const tasa = leerTasa(datos.tasa);
    const { vence } = datos;
    exigir(!vence || vence === previa?.vence || vence > momento.slice(0, 10), 'La fecha en que vence va después de hoy.');
    return {
      ...ahorro, moneda: previa?.moneda ?? datos.moneda, saldoInicial: previa?.saldoInicial ?? leerMonto(datos.saldo),
      ...(monto && { meta: sinVacios({ monto, fecha: datos.metaFecha }) }), ...(tasa && { tasaAnual: tasa }), ...(vence && { vence }),
    };
  }
  const diaCorte = Number(datos.diaCorte);
  const diaPago = Number(datos.diaPago);
  for (const dia of [diaCorte, diaPago]) exigir(Number.isInteger(dia) && dia >= 1 && dia <= 31, 'Los días van de 1 a 31.');
  const abierto = corteDe(base.fechaInicial, diaCorte);
  const cortes = { cerrado: sumarMeses(abierto, -1, diaCorte), abierto };
  const deudaInicial = Object.entries(cortes).flatMap(([cual, corte]) => ['CRC', 'USD']
    .map((suya) => ({ monto: opcional(datos[cual + suya]), moneda: suya, corte }))
    .filter(({ monto }) => monto > 0));
  const tarjeta = { ...base, diaCorte, diaPago, deudaInicial };
  if (datos.limite?.trim()) tarjeta.limite = { monto: leerMonto(datos.limite), moneda: datos.limiteMoneda };
  else delete tarjeta.limite;
  return tarjeta;
}

export function deudaDesde({ movimientos }, datos, previa, momento) {
  const { clase, moneda } = previa ?? datos;
  const persona = datos.persona.trim();
  const cuota = opcional(datos.cuota);
  const tasaAnual = leerTasa(datos.tasa);
  const proximo = cuota ? datos.proximo : undefined;
  exigir(persona, 'Escribe el nombre.');
  exigir(clase !== 'banco' || cuota, 'Escribe la cuota.');
  exigir(!cuota || proximo, 'Elige la fecha de la próxima cuota.');
  const saldo = leerMonto(datos.saldo);
  const hoy = momento.slice(0, 10);
  const actual = previa && verDeuda(previa, movimientos, hoy, sumarMeses(hoy, 2, 31));
  const vence = actual?.cuotas[0]?.vence;
  if (previa && saldo === actual.saldo && cuota === (previa.cuota ?? 0) && tasaAnual === (previa.tasaAnual ?? 0) && (!cuota || proximo === vence)) {
    return { deudas: [{ ...previa, persona }] };
  }
  const deuda = sinVacios({
    id: previa?.id ?? crypto.randomUUID(), clase, persona, moneda, saldo, fecha: momento,
    ...(cuota && { cuota, proximo, diaPago: proximo === vence ? previa.diaPago : Number(proximo.slice(8)) }),
    ...(cuota && tasaAnual && { tasaAnual }),
  });
  const incluidos = previa ? movimientosDe(previa, movimientos, hoy) : [];
  return {
    deudas: [deuda],
    ...(incluidos.length && { movimientos: incluidos.map((m) => ({ ...m, interes: actual.intereses.get(m.id) ?? 0 })) }),
  };
}

export function prestamoDesde(estado, movimiento, { deudaId, persona = '' }) {
  const { interes, ...m } = movimiento;
  const nombre = persona.trim();
  const posibles = deudasPara(estado, m);
  const deuda = deudaId ? posibles.find(({ id }) => id === deudaId) : posibles.find((d) => slug(d.persona) === slug(nombre) && esNuevo(m));
  if (deuda) {
    const yaIncluido = interes !== undefined && m.deudaId === deuda.id;
    return { movimientos: [{ ...m, deudaId: deuda.id, ...(yaIncluido && { interes }) }] };
  }
  const elegida = estado.deudas.find(({ id }) => id === deudaId);
  exigir(!elegida, `Ese préstamo está en ${elegida?.moneda === 'USD' ? 'dólares' : 'colones'}.`);
  exigir(esNuevo(m), 'Elige el préstamo.');
  exigir(nombre, m.tipo === 'presto' ? 'Escribe a quién le prestaste.' : 'Escribe quién te prestó.');
  const nueva = { id: crypto.randomUUID(), clase: m.tipo === 'presto' ? 'preste' : 'me_prestaron', persona: nombre, moneda: m.moneda, saldo: 0 };
  return { movimientos: [{ ...m, deudaId: nueva.id }], deudas: [nueva] };
}

const esNuevo = ({ tipo }) => ['presto', 'me_prestan'].includes(tipo);

export function prestamoPerdido({ id, moneda }, monto, momento) {
  return {
    movimientos: [{
      id: crypto.randomUUID(), tipo: 'gasto', fecha: momento, monto, moneda, deudaId: id,
      categoriaId: 'finanzas', descripcion: 'Préstamo perdido', estado: 'ok', origen: 'manual',
    }],
  };
}

export function fijoDesde(datos, previo) {
  const nombre = datos.nombre.trim();
  const monto = leerMonto(datos.monto);
  const { moneda, proximo, cuentaId, destinoId, categoriaId, subtipoId } = datos;
  const quincenal = datos.cadaMeses === 'quincena' || undefined;
  exigir(nombre, 'Escribe el nombre.');
  exigir(monto > 0, 'Escribe un monto mayor que cero.');
  exigir(proximo, 'Elige la fecha del próximo pago.');
  const dia = proximo === previo?.proximo ? previo.dia : Number(proximo.slice(8));
  return sinVacios({
    id: previo?.id ?? crypto.randomUUID(), nombre, monto, moneda, dia, cadaMeses: quincenal ? 1 : Number(datos.cadaMeses), quincenal, proximo,
    automatico: datos.automatico ? true : undefined, cuentaId, destinoId, categoriaId, subtipoId, enColones: datos.enColones && moneda === 'USD' ? true : undefined,
  });
}

export function pagarFijo({ apartados, cuentas = [], dolar }, fijo, movimiento, conApartado) {
  const venta = tasaDel(dolar, movimiento.fecha)?.venta;
  const loCobran = fijo.enColones && venta && movimiento.moneda === 'USD' && !movimiento.montoCuenta && cuentas.find(({ id }) => id === movimiento.cuentaId)?.clase === 'credito';
  const apartado = conApartado && apartados.find(({ fijoId, estado }) => fijoId === fijo.id && estado === 'activo');
  return {
    movimientos: [{ ...(loCobran ? cobradaEnColones(movimiento, venta) : movimiento), fijoId: fijo.id }],
    ...(apartado ? { apartados: [usarApartado(apartado, 'pago')] } : { fijos: [avanzar(fijo)] }),
  };
}

export function planDesde(datos, tarjeta, hoy) {
  const plazo = Number(datos.plazo);
  const cuotasPagadas = Number(datos.pagadas || 0);
  exigir(tarjeta, 'Elige la tarjeta.');
  exigir(esPlazo(plazo), PLAZO);
  exigir(Number.isInteger(cuotasPagadas) && cuotasPagadas >= 0 && cuotasPagadas < plazo, 'Las cuotas pagadas deben ser menos que el plazo.');
  const abierto = corteDe(hoy, tarjeta.diaCorte);
  const proximo = datos.proximo === 'cerrado' ? sumarMeses(abierto, -1, tarjeta.diaCorte) : abierto;
  return {
    cuentaId: tarjeta.id, comercio: datos.comercio?.trim() ?? '', total: leerMonto(datos.total), moneda: datos.moneda,
    plazo, cuotasPagadas, primerCorte: sumarMeses(proximo, -cuotasPagadas, tarjeta.diaCorte),
  };
}

export function corregirPlan(plan, { total, moneda }) {
  const monto = leerMonto(total);
  exigir(monto > 0, 'Escribe el total de la compra.');
  return { planes: [{ ...plan, total: monto, moneda }] };
}

export function dolarDesde(datos, hoy) {
  const [compra, venta] = [datos.compra, datos.venta].map((texto) => (texto.trim() ? leerMonto(texto) / 100 : 0));
  exigir(compra > 0 && venta >= compra, 'Escribe los dos precios. La venta no puede ser menor que la compra.');
  return { dolar: [{ id: hoy, compra, venta }] };
}

function presupuestoDesde({ monto, dias, alMes }, nombre) {
  if (monto === undefined) return undefined;
  const valor = opcional(monto);
  exigir(valor > 0, `Escribe el monto de ${nombre}.`);
  exigir(!dias || dias.length, `Elige los días de ${nombre}.`);
  return sinVacios({ monto: valor, dias, alMes });
}

export function categoriaDesde(previa, { nombre, icono, color, tipos, ...general }) {
  exigir(nombre.trim(), 'Escribe el nombre de la categoría.');
  const subtipos = tipos.map((tipo) => ({ ...tipo, nombre: tipo.nombre.trim() }))
    .filter((tipo) => tipo.id || tipo.nombre || tipo.monto !== undefined || tipo.comercios?.trim())
    .map((tipo) => {
      exigir(tipo.nombre, 'Escribe el nombre del tipo, o quítalo.');
      return sinVacios({ id: tipo.id ?? crypto.randomUUID(), nombre: tipo.nombre, presupuesto: presupuestoDesde(tipo, tipo.nombre) });
    });
  return sinVacios({
    id: previa?.id ?? crypto.randomUUID(), nombre: nombre.trim(), icono, color, subtipos,
    presupuesto: subtipos.some(({ presupuesto }) => presupuesto) ? undefined : presupuestoDesde(general, nombre.trim()),
  });
}

export const comerciosDe = ({ config }, categoriaId, subtipoId) => Object.entries(config.reglasCategoria ?? {})
  .filter(([, regla]) => regla.categoriaId === categoriaId && regla.subtipoId === subtipoId)
  .map(([nombre]) => nombre.replaceAll(',', '')).join(', ');

export function guardarComercios(estado, { id: categoriaId, subtipos }, tipos) {
  const { config } = estado;
  const cambiados = tipos.map(({ id, nombre = '', comercios = '' }) => ({ subtipoId: id ?? subtipos.find((tipo) => tipo.nombre === nombre.trim())?.id, comercios: comercios.trim() }))
    .filter(({ subtipoId, comercios }) => comercios !== comerciosDe(estado, categoriaId, subtipoId));
  const sinTipo = (regla) => regla.categoriaId === categoriaId && regla.subtipoId && !subtipos.some(({ id }) => id === regla.subtipoId);
  if (!cambiados.length && !reglasDe(estado).some(([, lista]) => lista.some(([, regla]) => sinTipo(regla)))) return {};
  const nuevas = cambiados.flatMap(({ subtipoId, comercios }) => comercios.split(/[,\n]+/).map((nombre) => nombre.trim()).filter(slug)
    .map((nombre) => [nombre, sinVacios({ categoriaId, subtipoId })]));
  const escritos = new Set(nuevas.map(([nombre]) => slug(nombre)));
  const quedan = Object.entries(config.reglasCategoria ?? {}).filter(([nombre, regla]) => !escritos.has(slug(nombre))
    && !cambiados.some(({ subtipoId }) => regla.categoriaId === categoriaId && regla.subtipoId === subtipoId));
  const reglasCategoria = Object.fromEntries([...quedan, ...nuevas]);
  return { config: [{ ...config, id: 'config', ...cambiarReglas({ config: { ...config, reglasCategoria } }, (regla) => (sinTipo(regla) ? sinSubtipo(regla) : regla)) }] };
}

export function guardarCategoria({ categorias }, nueva) {
  if (categorias.length) return { categorias: [nueva] };
  const lugar = INICIALES.findIndex(({ id }) => id === nueva.id);
  return { categorias: lugar < 0 ? [...INICIALES, nueva] : INICIALES.with(lugar, nueva) };
}

export const seUsaAlLeerCorreos = (id) => ['transporte', 'comida', 'finanzas', 'ingresos'].includes(id);

export const reglasDe = ({ config }) => ['reglasCategoria', 'palabras'].filter((tabla) => config[tabla]).map((tabla) => [tabla, Object.entries(config[tabla])]);

const cambiarReglas = (estado, cambio) => Object.fromEntries(reglasDe(estado)
  .map(([tabla, lista]) => [tabla, Object.fromEntries(lista.map(([nombre, regla]) => [nombre, cambio(regla)]))]));

const sinSubtipo = ({ subtipoId, ...resto }) => resto;

const usaCategoria = ({ categoriaId, partes = [] }, id) => categoriaId === id || partes.some((parte) => parte.categoriaId === id);

export const usosDeCategoria = (estado, id) => [...estado.movimientos, ...estado.fijos, ...reglasDe(estado).flatMap(([, reglas]) => reglas.map(([, regla]) => regla))]
  .filter((objeto) => usaCategoria(objeto, id)).length;

export function borrarCategoria(estado, id, destinoId) {
  exigir(!seUsaAlLeerCorreos(id), 'Esta categoría la usa el lector de correos. Puedes cambiarle el nombre.');
  const categoria = categoriasDe(estado.categorias).find((c) => c.id === id);
  const cambios = guardarCategoria(estado, { ...categoria, borrado: true });
  if (!usosDeCategoria(estado, id)) return cambios;
  exigir(destinoId && destinoId !== id, '¿A cuál categoría pasamos lo que tiene?');
  const pasar = (objeto) => (objeto.categoriaId === id ? { ...sinSubtipo(objeto), categoriaId: destinoId } : objeto);
  const movimientos = estado.movimientos.filter((m) => usaCategoria(m, id)).map((m) => ({ ...pasar(m), ...(m.partes && { partes: m.partes.map(pasar) }) }));
  const fijos = estado.fijos.filter((fijo) => usaCategoria(fijo, id)).map(pasar);
  const reglas = cambiarReglas(estado, pasar);
  return { ...cambios, ...(movimientos.length && { movimientos }), ...(fijos.length && { fijos }), ...(Object.keys(reglas).length && { config: [{ ...estado.config, id: 'config', ...reglas }] }) };
}

export function eventoDesde(datos, previo, hoy) {
  const nombre = datos.nombre.trim();
  const monto = leerMonto(datos.monto);
  const { moneda, fecha } = datos;
  exigir(nombre, 'Escribe el nombre.');
  exigir(monto > 0, 'Escribe un monto mayor que cero.');
  exigir(fecha, 'Elige la fecha.');
  exigir(fecha >= hoy || fecha === previo?.fecha, 'Esa fecha ya pasó.');
  return { ...previo, id: previo?.id ?? crypto.randomUUID(), nombre, monto, moneda, fecha, estado: 'activo' };
}
