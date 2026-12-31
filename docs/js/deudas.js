import { aCRC, tasaDel } from './dinero.js';
import { sumarDias, sumarMeses } from './fechas.js';
import { partesDe } from './movimientos.js';
import { resumenTarjeta } from './tarjeta.js';

const EFECTO = { presto: 1, me_prestan: 1, abono_mio: -1, abono_recibido: -1, gasto: -1 };
const CLASES = { presto: ['preste'], abono_recibido: ['preste'], me_prestan: ['me_prestaron'], abono_mio: ['me_prestaron', 'banco'] };
const DESTINOS = { pago: 'usado', ahorro: 'ahorro', liberar: 'liberado' };
const DIAS_POR_MES = 365.25 / 12;
const DIAS_ANTES = 15;
const DIAS_DE_GRACIA = 3;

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

export const deudaAntes = (deuda, movimientos, fecha) => ({
  ...deuda,
  saldo: deuda.saldo - sumar(movimientos.filter((m) => m.deudaId === deuda.id && m.interes !== undefined && cuenta(m) && m.fecha.slice(0, 10) > fecha),
    ({ tipo, monto, interes }) => EFECTO[tipo] * (monto - interes)),
});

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

export function totales({ cuentas, movimientos, planes, deudas, dolar, config: { tasaRef: tasa } }, hoy) {
  const enColones = ({ monto, moneda }) => aCRC(monto, moneda, tasa);
  const tarjetas = cuentas.filter(({ clase }) => clase === 'credito')
    .flatMap((tarjeta) => resumenTarjeta({ cuenta: tarjeta, movimientos, planes, hoy, tasa, dolar }).cortes);
  const de = (...clases) => sumar(deudas.filter(({ clase }) => clases.includes(clase)),
    (deuda) => enColones({ monto: Math.max(0, verDeuda(deuda, movimientos, hoy).saldo), moneda: deuda.moneda }));
  const sinNombre = (...tipos) => sumar(movimientos.filter((m) => tipos.includes(m.tipo) && !m.deudaId && cuenta(m)), (m) => EFECTO[m.tipo] * enColones(m));
  return {
    debo: sumar(tarjetas, ({ pendiente }) => pendiente.CRC + aCRC(pendiente.USD, 'USD', tasa)) + de('banco', 'me_prestaron') + sinNombre('me_prestan', 'abono_mio'),
    meDeben: de('preste') + sinNombre('presto', 'abono_recibido'),
  };
}

function avanzarQuincenas(fecha, veces) {
  const mitades = Number(fecha.slice(8)) > 15 ? veces + 1 : veces;
  return sumarMeses(fecha, Math.floor(mitades / 2), mitades % 2 ? 31 : 15);
}

export const faltaDe = ({ monto, lleva = 0 }) => monto - lleva;

export const conSuPrecio = (fijo, { monto }) => ({ ...fijo, monto: monto + (fijo.lleva ?? 0) });

export const avanzar = ({ lleva, ...fijo }, veces = 1) => ({
  ...fijo, proximo: fijo.quincenal ? avanzarQuincenas(fijo.proximo, veces) : sumarMeses(fijo.proximo, veces * (fijo.cadaMeses || 1), fijo.dia),
});

export function cadaCuanto({ quincenal, cadaMeses }) {
  if (quincenal) return 'cada quincena';
  return { 1: 'cada mes', 12: 'cada año' }[cadaMeses] ?? `cada ${cadaMeses} meses`;
}

export const siguePagandose = ({ proximo, destinoId }, cuentas = []) => !(proximo >= cuentas.find(({ id }) => id === destinoId)?.vence);

export function comoLoCobran(fijo, dolar, dia) {
  const { moneda, enColones } = fijo;
  const monto = faltaDe(fijo);
  const tasa = enColones && moneda === 'USD' ? tasaDel(dolar, dia)?.venta : undefined;
  return tasa ? { monto: aCRC(monto, moneda, tasa), moneda: 'CRC', tasa } : { monto, moneda };
}

export function pagosPorVencer({ cuentas = [], deudas = [], fijos = [], movimientos, dolar }, hoy, hasta) {
  const cuotas = deudas.filter(({ clase }) => clase !== 'preste')
    .flatMap((deuda) => verDeuda(deuda, movimientos, hoy, hasta).cuotas.map((cuota) => ({ ...cuota, moneda: deuda.moneda, clase: 'cuota', nombre: deuda.persona })));
  const deFijos = fijos.flatMap((fijo) => {
    const { nombre, destinoId } = fijo;
    const pagos = [];
    for (let cada = fijo; cada.proximo <= hasta && siguePagandose(cada, cuentas); cada = avanzar(cada)) {
      pagos.push({ vence: cada.proximo, ...comoLoCobran(cada, dolar, cada.proximo), clase: destinoId ? 'aporte' : 'fijo', nombre });
    }
    return pagos;
  });
  return [...cuotas, ...deFijos];
}

export const enOrden = (fijos) => fijos.toSorted((a, b) => a.proximo.localeCompare(b.proximo) || a.nombre.localeCompare(b.nombre));

export const ultimoCobro = (fijo, movimientos) => movimientos.filter((m) => m.fijoId === fijo.id && m.comercio)
  .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];

export function categoriaDeFijo(fijo, movimientos) {
  const { categoriaId, subtipoId } = fijo.categoriaId ? fijo : movimientos.filter((m) => m.fijoId === fijo.id && m.categoriaId && cuenta(m))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))[0] ?? {};
  return { categoriaId, subtipoId };
}

export function cobrosPosibles(fijo, movimientos, hoy) {
  const comercio = ultimoCobro(fijo, movimientos)?.comercio;
  const falta = faltaDe(fijo);
  return movimientos
    .filter((m) => m.tipo === 'gasto' && cuenta(m) && !m.fijoId && !partesDe(m).some(({ apartadoId }) => apartadoId) && m.moneda === fijo.moneda
      && m.fecha.slice(0, 10) >= sumarDias(fijo.proximo, -DIAS_ANTES) && m.fecha.slice(0, 10) <= hoy)
    .map((m) => ({
      m, mismoMonto: m.monto === falta, mismoComercio: Boolean(comercio) && m.comercio === comercio,
      lejos: Math.abs(Date.parse(m.fecha.slice(0, 10)) - Date.parse(fijo.proximo)) / 86400000,
    }))
    .filter(({ mismoMonto, mismoComercio }) => (fijo.proximo <= hoy ? mismoMonto || mismoComercio : mismoMonto && !fijo.lleva))
    .sort((a, b) => b.mismoMonto - a.mismoMonto || b.mismoComercio - a.mismoComercio || a.lejos - b.lejos);
}

export function fijosPendientes(fijos, movimientos, hoy) {
  return enOrden(fijos).filter(({ destinoId }) => !destinoId)
    .map((fijo) => ({ fijo, posible: cobrosPosibles(fijo, movimientos, hoy)[0]?.m }))
    .filter(({ fijo, posible }) => posible || fijo.proximo <= (fijo.automatico ? sumarDias(hoy, -DIAS_DE_GRACIA) : hoy));
}

export function saltar(fijo) {
  const { id, nombre, moneda } = fijo;
  return { fijo: avanzar(fijo), apartado: { fijoId: id, nombre, monto: faltaDe(fijo), moneda, estado: 'activo' } };
}

export const usarApartado = (apartado, destino) => ({ ...apartado, estado: DESTINOS[destino] });
