import { aCentimos, aCRC } from './dinero.js';
import { corteDe, sumarMeses, venceDe } from './fechas.js';
import { asignacionInicial, resumen } from './motor.js';

const slug = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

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

export function leerMonto(texto) {
  let limpio = texto.trim();
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(limpio) || /^\d+,\d{1,2}$/.test(limpio)) {
    limpio = limpio.replaceAll('.', '').replace(',', '.');
  }
  return aCentimos(limpio);
}

function exigir(condicion, mensaje) {
  if (!condicion) throw new Error(mensaje);
}

const sinVacios = (objeto) => Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== undefined && valor !== ''));

export function movimientoDesde(estado, datos, hoy) {
  const { tipo, fecha, monto, moneda, cuentaId, destinoId, montoCuenta, categoriaId, subtipoId, descripcion, cuotas, planId } = datos;
  const cuenta = estado.cuentas.find(({ id }) => id === cuentaId);
  exigir(cuenta, 'Elige una cuenta.');
  exigir(monto > 0, 'Escribe un monto mayor que cero.');
  exigir(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(fecha), 'Elige la fecha.');
  const previo = estado.movimientos.find(({ id }) => id === datos.id) ?? {};
  const mismaCompra = previo.cuentaId === cuentaId && previo.fecha?.slice(0, 10) === fecha.slice(0, 10);
  const movimiento = {
    id: previo.id ?? crypto.randomUUID(),
    origen: previo.origen ?? 'manual',
    comercio: previo.comercio ?? datos.comercio,
    concepto: previo.concepto,
    quincena: previo.quincena,
    deudaId: previo.deudaId,
    corte: mismaCompra ? previo.corte : undefined,
    fechaCargo: mismaCompra ? previo.fechaCargo : undefined,
    editado: previo.id ? true : undefined,
    estado: 'ok',
    tipo, fecha, monto, moneda, cuentaId, categoriaId, subtipoId, descripcion,
  };
  const planes = [];

  if (tipo === 'traslado') {
    const destino = estado.cuentas.find(({ id }) => id === destinoId);
    exigir(destino && destino !== cuenta, 'Elige la cuenta de destino.');
    movimiento.destinoId = destinoId;
    movimiento.planId = planId;
    if (moneda !== cuenta.moneda && cuenta.clase === 'debito') {
      exigir(montoCuenta > 0, `Escribe cuánto salió en ${cuenta.moneda}.`);
      Object.assign(movimiento, { monto: montoCuenta, moneda: cuenta.moneda, montoDestino: monto, monedaDestino: moneda });
    } else if (destino.clase === 'debito' && destino.moneda !== moneda) {
      exigir(montoCuenta > 0, `Escribe cuánto entró en ${destino.moneda}.`);
      Object.assign(movimiento, { montoDestino: montoCuenta, monedaDestino: destino.moneda });
    }
  } else if (cuenta.clase === 'debito') {
    if (moneda !== cuenta.moneda) {
      exigir(montoCuenta > 0, `Escribe cuánto fue en ${cuenta.moneda}.`);
      movimiento.montoCuenta = montoCuenta;
    }
  } else if (tipo === 'gasto') {
    const plan = estado.planes.find(({ id }) => id === previo.planId);
    if (plan) {
      movimiento.planId = plan.id;
      planes.push({ ...plan, total: monto, moneda, cuentaId });
    } else if (cuotas > 1) {
      movimiento.planId = crypto.randomUUID();
      planes.push(sinVacios({
        id: movimiento.planId, cuentaId, comercio: datos.comercio || descripcion, total: monto, moneda,
        plazo: cuotas, primerCorte: corteDe(fecha, cuenta.diaCorte), cuotasPagadas: 0,
      }));
    } else if (mismaCompra && previo.monto === monto && previo.moneda === moneda && previo.asignacion) {
      movimiento.asignacion = previo.asignacion;
    } else {
      movimiento.asignacion = asignar(estado, cuenta, { fecha, monto, moneda, id: previo.id }, hoy);
    }
  }
  return planes.length ? { movimientos: [sinVacios(movimiento)], planes } : { movimientos: [sinVacios(movimiento)] };
}

function asignar(estado, cuenta, { fecha, monto, moneda, id }, hoy) {
  const sinEste = { ...estado, movimientos: estado.movimientos.filter((m) => m.id !== id) };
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

export function borrarMovimiento({ movimientos, planes }, id) {
  const movimiento = movimientos.find((m) => m.id === id);
  const cambios = { movimientos: [{ ...movimiento, borrado: true }] };
  const plan = movimiento.tipo === 'gasto' && planes.find((p) => p.id === movimiento.planId);
  if (plan) cambios.planes = [{ ...plan, borrado: true }];
  return cambios;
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

export function cuentaDesde(datos, previa, momento) {
  const nombre = datos.nombre.trim();
  exigir(nombre, 'Escribe el nombre.');
  const base = { ...previa, nombre, clase: datos.clase, fechaInicial: previa?.fechaInicial ?? momento };
  if (datos.ultimos4 !== undefined) base.ultimos4 = leerDigitos(datos.ultimos4);
  if (datos.clase === 'debito') {
    return { ...base, moneda: datos.moneda, saldoInicial: leerMonto(datos.saldo) };
  }
  const diaCorte = Number(datos.diaCorte);
  const diaPago = Number(datos.diaPago);
  for (const dia of [diaCorte, diaPago]) exigir(Number.isInteger(dia) && dia >= 1 && dia <= 31, 'Los días van de 1 a 31.');
  const abierto = corteDe(base.fechaInicial, diaCorte);
  const cortes = { cerrado: sumarMeses(abierto, -1, diaCorte), abierto };
  const deudaInicial = Object.entries(cortes).flatMap(([cual, corte]) => ['CRC', 'USD']
    .map((moneda) => ({ monto: opcional(datos[cual + moneda]), moneda, corte }))
    .filter(({ monto }) => monto > 0));
  const tarjeta = { ...base, diaCorte, diaPago, deudaInicial };
  if (datos.limite?.trim()) tarjeta.limite = { monto: leerMonto(datos.limite), moneda: datos.limiteMoneda };
  else delete tarjeta.limite;
  return tarjeta;
}

export function planDesde(datos, tarjeta, hoy) {
  const plazo = Number(datos.plazo);
  const cuotasPagadas = Number(datos.pagadas || 0);
  exigir(tarjeta, 'Elige la tarjeta.');
  exigir(Number.isInteger(plazo) && plazo >= 2 && plazo <= 120, 'El plazo va de 2 a 120 cuotas.');
  exigir(Number.isInteger(cuotasPagadas) && cuotasPagadas >= 0 && cuotasPagadas < plazo, 'Las cuotas pagadas deben ser menos que el plazo.');
  const abierto = corteDe(hoy, tarjeta.diaCorte);
  const proximo = datos.proximo === 'cerrado' ? sumarMeses(abierto, -1, tarjeta.diaCorte) : abierto;
  return {
    cuentaId: tarjeta.id, comercio: datos.comercio?.trim() ?? '', total: leerMonto(datos.total), moneda: datos.moneda,
    plazo, cuotasPagadas, primerCorte: sumarMeses(proximo, -cuotasPagadas, tarjeta.diaCorte),
  };
}

export function categoriaDesde(previa, nombre, texto) {
  exigir(nombre.trim(), 'Escribe el nombre de la categoría.');
  const nombres = texto.split(/[,\n]/).map((parte) => parte.trim()).filter(Boolean);
  const antes = previa?.subtipos ?? [];
  const libres = antes.filter((subtipo) => !nombres.includes(subtipo.nombre));
  const subtipos = nombres.map((actual, i) => antes.find((subtipo) => subtipo.nombre === actual)
    ?? (libres.includes(antes[i]) ? { id: antes[i].id, nombre: actual } : { id: crypto.randomUUID(), nombre: actual }));
  return { id: previa?.id ?? crypto.randomUUID(), nombre: nombre.trim(), subtipos };
}
