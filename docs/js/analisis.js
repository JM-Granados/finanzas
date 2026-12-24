import { interesesDe, totales } from './deudas.js';
import { aCRC } from './dinero.js';
import { diasDePago, sumarDias, sumarMeses } from './fechas.js';
import { costoDe } from './movimientos.js';
import { cuotasDe } from './tarjeta.js';

const dia = (fecha) => fecha.slice(0, 10);
const cuenta = ({ estado }) => estado !== 'ignorado';
const sumar = (lista) => lista.reduce((total, { monto }) => total + monto, 0);

export function gastosDe(estado, desde, hasta) {
  const { cuentas, movimientos, planes, config: { tasaRef: tasa } } = estado;
  const intereses = interesesDe(estado, hasta);
  const compras = new Map(movimientos.filter((m) => m.tipo === 'gasto' && m.planId && cuenta(m)).map((m) => [m.planId, m]));
  const gastos = movimientos.filter((m) => cuenta(m) && !m.planId && (m.tipo === 'gasto' || intereses.get(m.id) > 0)).map((m) => {
    const interes = intereses.get(m.id);
    const { monto, moneda } = costoDe(cuentas, m, interes);
    const { categoriaId, subtipoId } = interes ? { categoriaId: 'finanzas', subtipoId: 'intereses' } : m;
    return { m, fecha: dia(m.fecha), monto: aCRC(monto, moneda, tasa), categoriaId, subtipoId };
  });
  const cuotas = planes.flatMap((plan) => {
    const m = compras.get(plan.id);
    return cuotasDe(plan, 0).map(({ corte, monto }, i) => ({
      m, plan, fecha: m ? sumarMeses(m.fecha, i, Number(m.fecha.slice(8, 10))) : corte,
      monto: aCRC(monto, plan.moneda, tasa), categoriaId: m?.categoriaId, subtipoId: m?.subtipoId,
    }));
  });
  return [...gastos, ...cuotas].filter(({ fecha }) => fecha >= desde && fecha <= hasta).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

const agrupar = (lista, campo) => [...Map.groupBy(lista, (gasto) => gasto[campo])]
  .map(([id, gastos]) => ({ id, monto: sumar(gastos), gastos })).sort((a, b) => b.monto - a.monto);

export function porCategoria(estado, desde, hasta) {
  const gastos = gastosDe(estado, desde, hasta);
  return {
    total: sumar(gastos),
    categorias: agrupar(gastos, 'categoriaId').map(({ id, monto, gastos: suyos }) => ({
      id, monto, tipos: agrupar(suyos, 'subtipoId').map((tipo) => ({ id: tipo.id, monto: tipo.monto })),
    })),
  };
}

export function ingresosDe({ cuentas, movimientos, config: { tasaRef: tasa } }, desde, hasta) {
  const tarjetas = cuentas.filter(({ clase }) => clase === 'credito').map(({ id }) => id);
  return movimientos.filter((m) => m.tipo === 'ingreso' && cuenta(m) && !tarjetas.includes(m.cuentaId)).map((m) => {
    const { monto, moneda } = costoDe(cuentas, m);
    return { m, fecha: m.quincena ?? dia(m.fecha), monto: aCRC(monto, moneda, tasa) };
  }).filter(({ fecha }) => fecha >= desde && fecha <= hasta);
}

export function porQuincena(estado, desde, hasta) {
  const dias = diasDePago(desde, hasta, estado.config.feriados);
  const gastos = gastosDe(estado, desde, hasta);
  const ingresos = ingresosDe(estado, desde, hasta);
  return dias.map((inicio, i) => {
    const fin = dias[i + 1] ? sumarDias(dias[i + 1], -1) : hasta;
    const suma = (lista) => sumar(lista.filter(({ fecha }) => fecha >= inicio && fecha <= fin));
    return { desde: inicio, hasta: fin, entra: suma(ingresos), sale: suma(gastos) };
  });
}

export function deudaEnElTiempo(estado, desde, hasta) {
  const compras = new Map(estado.movimientos.filter((m) => m.tipo === 'gasto' && m.planId).map((m) => [m.planId, dia(m.fecha)]));
  const fechas = new Set([desde, ...diasDePago(desde, hasta, estado.config.feriados), hasta]);
  return [...fechas].map((fecha) => ({
    fecha,
    monto: totales({
      ...estado,
      movimientos: estado.movimientos.filter((m) => dia(m.fecha) <= fecha),
      planes: estado.planes.filter(({ id }) => (compras.get(id) ?? fecha) <= fecha),
    }, fecha).debo,
  }));
}

export const inicioDe = ({ cuentas }, hoy) => cuentas.map(({ fechaInicial }) => dia(fechaInicial)).sort()[0] ?? hoy;
