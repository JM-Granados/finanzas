import { aCRC } from './dinero.js';
import { sumarDias, sumarMeses } from './fechas.js';
import { resumenTarjeta } from './tarjeta.js';

const EFECTO = { presto: 1, me_prestan: 1, abono_mio: -1, abono_recibido: -1, gasto: -1 };
const CLASES = { presto: ['preste'], abono_recibido: ['preste'], me_prestan: ['me_prestaron'], abono_mio: ['me_prestaron', 'banco'] };
const DESTINOS = { pago: 'usado', ahorro: 'ahorro', liberar: 'liberado' };
const DIAS_POR_MES = 365.25 / 12;

const cuenta = ({ estado, borrado }) => estado !== 'ignorado' && !borrado;
const sumar = (lista, valor) => lista.reduce((total, objeto) => total + valor(objeto), 0);
const mesesEntre = (desde, hasta) => Math.max(0, Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000 / DIAS_POR_MES));

export const esPrestamo = ({ tipo }) => Boolean(CLASES[tipo]);

export const deudasPara = ({ deudas }, { tipo, moneda }) => deudas.filter((deuda) => CLASES[tipo].includes(deuda.clase) && deuda.moneda === moneda);

const interesDe = ({ saldo, tasaAnual = 0 }, meses) => Math.max(0, Math.round((saldo * tasaAnual * meses) / 1200));

export function abonar(deuda, monto, meses = 1) {
  const interes = Math.min(monto, interesDe(deuda, meses));
  return { saldo: deuda.saldo - monto + interes, interes, principal: monto - interes };
}

export const movimientosDe = (deuda, movimientos, hoy) => movimientos
  .filter((m) => m.deudaId === deuda.id && EFECTO[m.tipo] && cuenta(m) && m.interes === undefined
    && m.fecha >= (deuda.fecha ?? '') && m.fecha.slice(0, 10) <= hoy)
  .sort((a, b) => a.fecha.localeCompare(b.fecha));

export function verDeuda(deuda, movimientos, hoy, hasta = hoy) {
  const { cuota, proximo, diaPago, tasaAnual } = deuda;
  const suyos = movimientosDe(deuda, movimientos, hoy);
  const intereses = new Map();
  let { saldo } = deuda;
  let cobrado = proximo && sumarMeses(proximo, -1, diaPago);
  for (const m of suyos) {
    if (m.tipo === 'abono_mio' && tasaAnual) {
      const meses = mesesEntre(cobrado, m.fecha.slice(0, 10));
      const pago = abonar({ saldo, tasaAnual }, m.monto, meses);
      intereses.set(m.id, pago.interes);
      cobrado = sumarMeses(cobrado, meses, diaPago);
      saldo = pago.saldo;
    } else {
      saldo += EFECTO[m.tipo] * m.monto;
    }
  }

  const programadas = [];
  for (let i = 0; cuota && sumarMeses(proximo, i, diaPago) <= hasta; i += 1) {
    programadas.push({ vence: sumarMeses(proximo, i, diaPago), pendiente: cuota });
  }
  for (const m of suyos.filter(({ tipo, extra }) => tipo === 'abono_mio' && !extra)) {
    let resto = m.monto;
    for (const programada of programadas) {
      const parte = Math.min(resto, programada.pendiente);
      programada.pendiente -= parte;
      resto -= parte;
      if (programada.vence >= m.fecha.slice(0, 10)) break;
    }
  }
  const cuotas = [];
  let queda = saldo;
  for (const { vence, pendiente } of programadas) {
    const monto = Math.min(pendiente, queda + interesDe({ saldo: queda, tasaAnual }, 1));
    if (monto <= 0) continue;
    cuotas.push({ vence, monto });
    queda = abonar({ saldo: queda, tasaAnual }, monto).saldo;
  }
  return { saldo, intereses, cuotas };
}

export function interesesDe({ deudas, movimientos }, hoy) {
  const fijados = movimientos.filter(({ interes }) => interes > 0).map(({ id, interes }) => [id, interes]);
  const calculados = deudas.filter(({ tasaAnual }) => tasaAnual).flatMap((deuda) => [...verDeuda(deuda, movimientos, hoy).intereses]);
  return new Map([...fijados, ...calculados]);
}

export function totales({ cuentas, movimientos, planes, deudas, config: { tasaRef: tasa } }, hoy) {
  const enColones = ({ monto, moneda }) => aCRC(monto, moneda, tasa);
  const tarjetas = cuentas.filter(({ clase }) => clase === 'credito')
    .flatMap((tarjeta) => resumenTarjeta({ cuenta: tarjeta, movimientos, planes, hoy, tasa }).cortes);
  const de = (...clases) => sumar(deudas.filter(({ clase }) => clases.includes(clase)),
    (deuda) => enColones({ monto: Math.max(0, verDeuda(deuda, movimientos, hoy).saldo), moneda: deuda.moneda }));
  const sinNombre = (...tipos) => sumar(movimientos.filter((m) => tipos.includes(m.tipo) && !m.deudaId && cuenta(m)), (m) => EFECTO[m.tipo] * enColones(m));
  return {
    debo: sumar(tarjetas, ({ pendiente }) => pendiente.CRC + aCRC(pendiente.USD, 'USD', tasa)) + de('banco', 'me_prestaron') + sinNombre('me_prestan', 'abono_mio'),
    meDeben: de('preste') + sinNombre('presto', 'abono_recibido'),
  };
}

export const avanzar = (fijo, veces = 1) => ({ ...fijo, proximo: sumarMeses(fijo.proximo, veces * (fijo.cadaMeses || 1), fijo.dia) });

export function pagosPorVencer({ deudas = [], fijos = [], movimientos }, hoy, hasta) {
  const cuotas = deudas.filter(({ clase }) => clase !== 'preste')
    .flatMap((deuda) => verDeuda(deuda, movimientos, hoy, hasta).cuotas.map((cuota) => ({ ...cuota, moneda: deuda.moneda })));
  const deFijos = fijos.flatMap((fijo) => {
    const pagos = [];
    for (let cada = fijo; cada.proximo <= hasta; cada = avanzar(cada)) pagos.push({ vence: cada.proximo, monto: fijo.monto, moneda: fijo.moneda });
    return pagos;
  });
  return [...cuotas, ...deFijos];
}

export const enOrden = (fijos) => fijos.toSorted((a, b) => a.proximo.localeCompare(b.proximo) || a.nombre.localeCompare(b.nombre));

export function fijosPendientes(fijos, movimientos, hoy) {
  return enOrden(fijos).map((fijo) => ({
    fijo,
    posible: movimientos.find((m) => m.tipo === 'gasto' && cuenta(m) && !m.fijoId && m.monto === fijo.monto && m.moneda === fijo.moneda
      && m.fecha.slice(0, 10) >= sumarDias(fijo.proximo, -15) && m.fecha.slice(0, 10) <= hoy),
  })).filter(({ fijo, posible }) => posible || fijo.proximo <= hoy);
}

export function saltar(fijo) {
  const { id, nombre, monto, moneda } = fijo;
  return { fijo: avanzar(fijo), apartado: { fijoId: id, nombre, monto, moneda, estado: 'activo' } };
}

export const usarApartado = (apartado, destino) => ({ ...apartado, estado: DESTINOS[destino] });
