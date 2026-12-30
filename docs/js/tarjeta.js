import { aCRC, tasaDel } from './dinero.js';
import { corteDe, sumarMeses, venceDe } from './fechas.js';
import { cambiosDe } from './movimientos.js';

const MONEDAS = ['CRC', 'USD'];
const cero = () => ({ CRC: 0, USD: 0 });

export const SIN_PROCESAR = '9999-12-31';

export const sinProcesar = ({ fechaCargo }) => fechaCargo === SIN_PROCESAR;

export const procesada = ({ fechaCargo, ...m }) => (fechaCargo && fechaCargo !== SIN_PROCESAR ? { ...m, fechaCargo } : m);

const flota = ({ corte, fechaCargo = '' }, hoy) => !corte && fechaCargo.slice(0, 10) > hoy;

export const corteDeMovimiento = (m, { diaCorte }, hoy) => (m.corte ? sumarMeses(m.corte, 0, diaCorte) : corteDe(flota(m, hoy) ? hoy : m.fechaCargo || m.fecha, diaCorte));

const sumar = (lista) => lista.reduce((total, { monto }) => total + monto, 0);

export function cuotasDe(plan, extras, diaCorte = Number(plan.primerCorte.slice(8))) {
  const parte = Math.floor(plan.total / plan.plazo / 10) * 10;
  const ultima = plan.plazo - 1;
  const cuotas = Array.from({ length: plan.plazo }, (_, i) => ({ corte: sumarMeses(plan.primerCorte, i, diaCorte), monto: i < ultima ? parte : plan.total - parte * ultima }))
    .slice(plan.cuotasPagadas);
  let resto = extras;
  for (const cuota of cuotas.toReversed()) {
    const baja = Math.min(resto, cuota.monto);
    cuota.monto -= baja;
    resto -= baja;
  }
  return cuotas.filter(({ monto }) => monto > 0);
}

function cobrar({ moneda }, cuotas, dolar) {
  return cuotas.map(({ corte, monto }) => {
    const tasa = moneda === 'USD' ? tasaDel(dolar, corte)?.compra : undefined;
    return tasa ? { corte, monto: aCRC(monto, moneda, tasa), moneda: 'CRC', tasa } : { corte, monto, moneda };
  });
}

function loQueFalta({ id, moneda }, cuotas) {
  const faltan = cuotas.filter(({ monto }) => monto > 0);
  const saldo = sumar(faltan);
  return {
    id, moneda: cuotas[0]?.moneda ?? moneda, saldo, restantes: faltan.length, cuotas: faltan.map(({ corte, monto, tasa }) => ({ corte, monto, ...(tasa && { tasa }) })),
    ...(faltan[0]?.tasa && { tasa: saldo / faltan.reduce((total, { monto, tasa }) => total + monto / tasa, 0) }),
  };
}

export const cobradaEnColones = (m, venta) => ({
  ...m, montoCuenta: aCRC(m.monto, m.moneda, venta), ...(m.asignacion && { asignacion: m.asignacion.map((parte) => ({ ...parte, monto: Math.round(parte.monto * venta) })) }),
});

export function cobradaEnDolares({ montoCuenta, ...m }) {
  return { ...m, ...(m.asignacion && { asignacion: m.asignacion.map((parte) => ({ ...parte, monto: Math.round((parte.monto * m.monto) / montoCuenta) })) }) };
}

export function loQueDebes(cortes, abierto) {
  const hoy = cero();
  const despues = cero();
  for (const { corte, compras, pagado, pendiente } of cortes) {
    for (const moneda of MONEDAS) {
      const ya = corte <= abierto ? pendiente[moneda] : Math.max(0, compras[moneda] - pagado[moneda]);
      hoy[moneda] += ya;
      despues[moneda] += pendiente[moneda] - ya;
    }
  }
  return { hoy, despues };
}

export function aplicarPago(cortes, monto, moneda) {
  let sobrante = monto;
  const aplicado = [];
  for (const { corte, pendiente } of cortes.toSorted((a, b) => a.vence.localeCompare(b.vence))) {
    const parte = Math.min(sobrante, pendiente[moneda]);
    if (parte > 0) aplicado.push({ corte, monto: parte });
    sobrante -= parte;
  }
  return { aplicado, sobrante };
}

export function resumenTarjeta({ cuenta, movimientos, planes, hoy, tasa, dolar }) {
  const porCorte = new Map();
  const enCorte = (corte) => {
    if (!porCorte.has(corte)) {
      porCorte.set(corte, {
        corte, vence: venceDe(corte, cuenta.diaPago), compras: cero(), flotante: cero(), cuotas: cero(), pagado: cero(), pendiente: cero(), asignado: [],
      });
    }
    return porCorte.get(corte);
  };
  const comprar = (corte, { monto, moneda, fecha, asignacion }) => {
    const destino = enCorte(corte);
    destino.compras[moneda] += monto;
    destino.asignado.push(...asignar(monto, asignacion ?? [], fecha, destino.vence).map((parte) => ({ ...parte, moneda })));
  };

  const propios = planes
    .filter((plan) => plan.cuentaId === cuenta.id && !plan.borrado)
    .map((plan) => ({ plan, extras: 0 }));
  const pagos = cero();
  const devoluciones = [];

  for (const deuda of cuenta.deudaInicial ?? []) comprar(deuda.corte, { ...deuda, fecha: cuenta.fechaInicial });
  for (const { m, signo, monto, moneda } of cambiosDe(cuenta, movimientos, hoy)) {
    const propio = propios.find(({ plan }) => plan.id === m.planId);
    const suyo = corteDeMovimiento(m, cuenta, hoy);
    if (signo < 0 && !propio) {
      comprar(suyo, { monto, moneda, fecha: m.fecha, asignacion: m.asignacion });
      if (flota(m, hoy)) enCorte(suyo).flotante[moneda] += monto;
    } else if (signo > 0 && propio) {
      if (moneda !== propio.plan.moneda) throw new Error('El pago extraordinario debe estar en la moneda de la compra a tasa cero.');
      propio.extras += monto;
    } else if (m.tipo === 'ingreso') {
      devoluciones.push({ desde: suyo, monto, moneda });
    } else if (signo > 0) {
      pagos[moneda] += monto;
    }
  }

  for (const propio of propios) {
    const { plan, extras } = propio;
    propio.cuotas = cobrar(plan, cuotasDe(plan, extras, cuenta.diaCorte), dolar);
    pagos[plan.moneda] += Math.max(0, extras - sumar(cuotasDe(plan, 0, cuenta.diaCorte)));
    for (const { corte, monto, moneda } of propio.cuotas) enCorte(corte).cuotas[moneda] += monto;
  }

  const cortes = [...porCorte.values()].sort((a, b) => a.corte.localeCompare(b.corte));
  const aFavor = cero();
  const aplicar = (suyos, total, moneda) => {
    const { aplicado, sobrante } = aplicarPago(suyos, total, moneda);
    for (const { corte, monto } of aplicado) {
      porCorte.get(corte).pagado[moneda] += monto;
      porCorte.get(corte).pendiente[moneda] -= monto;
    }
    aFavor[moneda] += sobrante;
  };
  for (const moneda of MONEDAS) for (const corte of cortes) corte.pendiente[moneda] = corte.compras[moneda] + corte.cuotas[moneda];
  for (const { desde, monto, moneda } of devoluciones) aplicar(cortes.filter(({ corte }) => corte >= desde), monto, moneda);
  for (const moneda of MONEDAS) aplicar(cortes, pagos[moneda], moneda);

  const flotante = cero();
  for (const corte of cortes) for (const moneda of MONEDAS) flotante[moneda] += Math.min(corte.flotante[moneda], corte.pendiente[moneda]);
  return { cortes, flotante, planes: saldosDePlanes(propios, cortes), cupo: cupoDe(cuenta.limite, cortes, tasaDel(dolar, hoy)?.compra ?? tasa), aFavor };
}

export function historialDeCuotas({ cuenta, movimientos, planes, hoy, dolar }) {
  const cuotas = planes.filter((plan) => plan.cuentaId === cuenta.id && !plan.borrado).flatMap((plan) => cobrar(plan, cuotasDe(plan, 0, cuenta.diaCorte), dolar)
    .map(({ corte, monto, ...cobro }, i) => ({ plan, numero: plan.cuotasPagadas + i + 1, corte, vence: venceDe(corte, cuenta.diaPago), monto, falta: monto, hechos: [], ...cobro })));
  if (!cuotas.length) return [];
  const cambios = cambiosDe(cuenta, movimientos, hoy);
  const suyos = cambios.map(({ m }) => m);
  const compradas = new Map(movimientos.filter(({ tipo, planId }) => tipo === 'gasto' && planId).map(({ planId, fecha }) => [planId, fecha]));
  const momentos = new Set(cambios.filter(({ m, signo }) => signo > 0 || m.planId).map(({ m }) => m.fecha));
  for (const momento of [...momentos].sort()) {
    const fecha = momento.slice(0, 10);
    const hasta = suyos.filter((m) => m.fecha <= momento);
    const vigentes = planes.filter(({ id }) => (compradas.get(id) ?? momento) <= momento);
    const saldos = new Map(resumenTarjeta({ cuenta, movimientos: hasta, planes: vigentes, hoy: fecha, dolar }).planes.map((plan) => [plan.id, plan.cuotas]));
    for (const cuota of cuotas.filter(({ plan }) => saldos.has(plan.id))) {
      const falta = saldos.get(cuota.plan.id).find(({ corte }) => corte === cuota.corte)?.monto ?? 0;
      if (falta < cuota.falta) {
        cuota.hechos.push({ fecha, monto: cuota.falta - falta });
        cuota.falta = falta;
      }
    }
  }
  return cuotas;
}

export const planesPorPagar = (datos) => [...Map.groupBy(historialDeCuotas(datos), ({ plan }) => plan)]
  .map(([plan, cuotas]) => loQueFalta(plan, cuotas.map((cuota) => ({ ...cuota, monto: cuota.falta }))));

function asignar(monto, asignacion, fecha, vence) {
  let resto = monto;
  const partes = [];
  for (const parte of asignacion.toSorted((a, b) => a.fecha.localeCompare(b.fecha))) {
    const usado = Math.min(resto, parte.monto);
    if (usado > 0) partes.push({ fecha: parte.fecha < vence ? parte.fecha : vence, monto: usado });
    resto -= usado;
  }
  if (resto > 0) partes.push({ fecha: fecha.slice(0, 10), monto: resto });
  return partes;
}

function saldosDePlanes(propios, cortes) {
  const paraCuotas = new Map(cortes.map(({ corte, compras, flotante, pagado }) => [corte, {
    CRC: Math.max(0, pagado.CRC - compras.CRC + flotante.CRC),
    USD: Math.max(0, pagado.USD - compras.USD + flotante.USD),
  }]));
  return propios.map(({ plan, cuotas }) => loQueFalta(plan, cuotas.map((cuota) => {
    const pagado = Math.min(cuota.monto, paraCuotas.get(cuota.corte)[cuota.moneda]);
    paraCuotas.get(cuota.corte)[cuota.moneda] -= pagado;
    return { ...cuota, monto: cuota.monto - pagado };
  })));
}

function cupoDe(limite, cortes, tasa) {
  if (!limite) return null;
  const deuda = { CRC: 0, USD: 0 };
  for (const { pendiente } of cortes) for (const moneda of MONEDAS) deuda[moneda] += pendiente[moneda];
  if (deuda[limite.moneda === 'CRC' ? 'USD' : 'CRC'] > 0 && !(tasa > 0)) return undefined;
  if (limite.moneda === 'CRC') return limite.monto - deuda.CRC - aCRC(deuda.USD, 'USD', tasa);
  return limite.monto - deuda.USD - Math.round(deuda.CRC / (tasa || 1));
}
