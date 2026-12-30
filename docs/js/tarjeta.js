import { aCRC, repartir } from './dinero.js';
import { corteDe, sumarMeses, venceDe } from './fechas.js';
import { cambiosDe } from './movimientos.js';

const MONEDAS = ['CRC', 'USD'];
const cero = () => ({ CRC: 0, USD: 0 });

export const corteDeMovimiento = (m, { diaCorte }) => (m.corte ? sumarMeses(m.corte, 0, diaCorte) : corteDe(m.fechaCargo || m.fecha, diaCorte));

const sumar = (lista) => lista.reduce((total, { monto }) => total + monto, 0);

export function cuotasDe(plan, extras, diaCorte = Number(plan.primerCorte.slice(8))) {
  const cuotas = repartir(plan.total, plan.plazo)
    .map((monto, i) => ({ corte: sumarMeses(plan.primerCorte, i, diaCorte), monto }))
    .slice(plan.cuotasPagadas);
  let resto = extras;
  for (const cuota of cuotas.toReversed()) {
    const baja = Math.min(resto, cuota.monto);
    cuota.monto -= baja;
    resto -= baja;
  }
  return cuotas.filter(({ monto }) => monto > 0);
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

export function resumenTarjeta({ cuenta, movimientos, planes, hoy, tasa }) {
  const porCorte = new Map();
  const enCorte = (corte) => {
    if (!porCorte.has(corte)) {
      porCorte.set(corte, {
        corte, vence: venceDe(corte, cuenta.diaPago), compras: cero(), cuotas: cero(), pagado: cero(), pendiente: cero(), asignado: [],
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
    const suyo = corteDeMovimiento(m, cuenta);
    if (signo < 0 && !propio) {
      comprar(suyo, { monto, moneda, fecha: m.fecha, asignacion: m.asignacion });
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
    propio.cuotas = cuotasDe(plan, extras, cuenta.diaCorte);
    pagos[plan.moneda] += Math.max(0, extras - sumar(cuotasDe(plan, 0, cuenta.diaCorte)));
    for (const { corte, monto } of propio.cuotas) enCorte(corte).cuotas[plan.moneda] += monto;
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

  const programadas = propios.flatMap(({ plan, cuotas }) => cuotas.map((cuota, i) => ({ ...cuota, planId: plan.id, numero: plan.cuotasPagadas + i + 1 })));
  return { cortes, planes: saldosDePlanes(propios, cortes), programadas, cupo: cupoDe(cuenta.limite, cortes, tasa), aFavor };
}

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
  const paraCuotas = new Map(cortes.map(({ corte, compras, pagado }) => [corte, {
    CRC: Math.max(0, pagado.CRC - compras.CRC),
    USD: Math.max(0, pagado.USD - compras.USD),
  }]));
  return propios.map(({ plan, cuotas }) => {
    const faltan = cuotas.map(({ corte, monto }) => {
      const pagado = Math.min(monto, paraCuotas.get(corte)[plan.moneda]);
      paraCuotas.get(corte)[plan.moneda] -= pagado;
      return { corte, monto: monto - pagado };
    }).filter(({ monto }) => monto > 0);
    return { id: plan.id, saldo: sumar(faltan), restantes: faltan.length, cuotas: faltan };
  });
}

function cupoDe(limite, cortes, tasa) {
  if (!limite) return null;
  const deuda = { CRC: 0, USD: 0 };
  for (const { pendiente } of cortes) for (const moneda of MONEDAS) deuda[moneda] += pendiente[moneda];
  if (deuda[limite.moneda === 'CRC' ? 'USD' : 'CRC'] > 0 && !(tasa > 0)) return undefined;
  if (limite.moneda === 'CRC') return limite.monto - deuda.CRC - aCRC(deuda.USD, 'USD', tasa);
  return limite.monto - deuda.USD - Math.round(deuda.CRC / (tasa || 1));
}
