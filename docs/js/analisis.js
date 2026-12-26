import { deudaAntes, interesesDe, totales } from './deudas.js';
import { aCRC } from './dinero.js';
import { diasDePago, sumarDias, sumarMeses } from './fechas.js';
import { costoDe, gastoDevuelto, partesDe } from './movimientos.js';
import { cuotasDe } from './tarjeta.js';

const dia = (fecha) => fecha.slice(0, 10);
const cuenta = ({ estado }) => estado !== 'ignorado';
const sumar = (lista) => lista.reduce((total, { monto }) => total + monto, 0);

export function gastosEn({ cuentas, movimientos = [], config: { tasaRef: tasa } }, lista, intereses) {
  const enColones = (m) => {
    const { monto, moneda } = costoDe(cuentas, m);
    return aCRC(monto, moneda, tasa);
  };
  const porDevolver = new Map();
  for (const m of movimientos.filter((otro) => otro.devuelveId && cuenta(otro))) {
    const gasto = gastoDevuelto(movimientos, m);
    if (gasto) porDevolver.set(gasto.id, (porDevolver.get(gasto.id) ?? 0) + enColones(m));
  }
  return lista.filter(cuenta).flatMap((m) => {
    const interes = intereses.get(m.id);
    if (interes > 0) return [{ m, monto: aCRC(interes, m.moneda, tasa), categoriaId: 'finanzas', subtipoId: 'intereses' }];
    let resta = porDevolver.get(m.id) ?? 0;
    return partesDe(m).filter(({ tipo }) => tipo === 'gasto').map((parte) => {
      const monto = enColones(parte);
      const devuelto = Math.min(resta, monto);
      resta -= devuelto;
      return { m: parte, monto: monto - devuelto, categoriaId: parte.categoriaId, subtipoId: parte.subtipoId, ...(devuelto && { devuelto }) };
    });
  });
}

export function gastosDe(estado, desde, hasta) {
  const { movimientos, planes, config: { tasaRef: tasa } } = estado;
  const intereses = interesesDe(estado, hasta);
  const compras = new Map(movimientos.filter((m) => m.tipo === 'gasto' && m.planId && cuenta(m)).map((m) => [m.planId, m]));
  const gastos = gastosEn(estado, movimientos.filter(({ planId }) => !planId), intereses).map((gasto) => ({ ...gasto, fecha: dia(gasto.m.fecha) }));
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

export function ingresosEn({ cuentas, movimientos = [], config: { tasaRef: tasa } }, lista) {
  const tarjetas = cuentas.filter(({ clase }) => clase === 'credito').map(({ id }) => id);
  return lista.filter((m) => cuenta(m) && !tarjetas.includes(m.cuentaId) && !gastoDevuelto(movimientos, m))
    .flatMap(partesDe).filter(({ tipo }) => tipo === 'ingreso').map((m) => {
      const { monto, moneda } = costoDe(cuentas, m);
      return { m, fecha: m.quincena ?? dia(m.fecha), monto: aCRC(monto, moneda, tasa) };
    });
}

export const ingresosDe = (estado, desde, hasta) => ingresosEn(estado, estado.movimientos).filter(({ fecha }) => fecha >= desde && fecha <= hasta);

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

export function enElTiempo(estado, desde, hasta, medir) {
  const compras = new Map(estado.movimientos.filter((m) => m.tipo === 'gasto' && m.planId).map((m) => [m.planId, dia(m.fecha)]));
  const fechas = new Set([desde, ...diasDePago(desde, hasta, estado.config.feriados), hasta]);
  return [...fechas].map((fecha) => ({
    fecha,
    ...medir({
      ...estado,
      deudas: estado.deudas.map((deuda) => deudaAntes(deuda, estado.movimientos, fecha)),
      movimientos: estado.movimientos.filter((m) => dia(m.fecha) <= fecha),
      planes: estado.planes.filter(({ id }) => (compras.get(id) ?? fecha) <= fecha),
    }, fecha),
  }));
}

export const deudaEnElTiempo = (estado, desde, hasta) => enElTiempo(estado, desde, hasta, (entonces, fecha) => ({ monto: totales(entonces, fecha).debo }));

export const inicioDe = ({ cuentas }, hoy) => cuentas.map(({ fechaInicial }) => dia(fechaInicial)).sort()[0] ?? hoy;
