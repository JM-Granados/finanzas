import { gastosDe, ingresosDe } from './analisis.js';
import { categoriaDeFijo, pagosPorVencer, verDeuda } from './deudas.js';
import { aCRC } from './dinero.js';
import { sumarDias, sumarMeses, venceDe } from './fechas.js';
import { categoriasDe } from './registro.js';
import { resumenTarjeta } from './tarjeta.js';

export const INGRESOS = 'ingresos';
export const SALARIO = 'quincena';

const sumar = (lista, campo) => lista.reduce((total, objeto) => total + (objeto[campo] ?? 0), 0);
const usado = ({ gastado, tope }) => gastado / Math.max(tope, 1);
const diaDeLaSemana = (fecha) => new Date(`${fecha}T00:00Z`).getUTCDay();
const pagoDe = ({ desde }) => (Number(desde.slice(8)) > 15 ? 30 : 15);

function contarDias({ desde, hasta }, dias) {
  let cuenta = 0;
  for (let dia = desde; dia <= hasta; dia = sumarDias(dia, 1)) if (dias.includes(diaDeLaSemana(dia))) cuenta += 1;
  return cuenta;
}

export function topeDe(presupuesto, quincenas) {
  if (!presupuesto) return null;
  const { monto, dias, alMes } = presupuesto;
  if (alMes) return { monto: monto * quincenas.filter((quincena) => pagoDe(quincena) === alMes).length };
  if (!dias) return { monto: monto * quincenas.length };
  const cuantos = quincenas.reduce((total, quincena) => total + contarDias(quincena, dias), 0);
  return { monto: monto * cuantos, dias: cuantos };
}

export function topeQueLoCuenta(categorias, { categoriaId, subtipoId }) {
  const categoria = categorias.find(({ id }) => id === categoriaId);
  const conTope = categoria?.subtipos.filter(({ presupuesto }) => presupuesto) ?? [];
  if (conTope.length) return conTope.find(({ id }) => id === subtipoId)?.presupuesto;
  return categoria?.presupuesto?.alMes ? categoria.presupuesto : undefined;
}

function loGastado(estado, { desde, hasta }, hoy) {
  const todas = categoriasDe(estado.categorias).filter(({ id }) => id !== INGRESOS);
  const gastos = gastosDe(estado, desde, hasta < hoy ? hasta : hoy);
  return { todas, gastos, sinDeudas: gastos.filter(({ m, plan }) => !plan && m.tipo === 'gasto' && !m.deudaId) };
}

function fijosPorPagar({ fijos, movimientos, config: { tasaRef } }, { hasta }, hoy) {
  if (hasta < hoy) return [];
  return fijos.filter(({ destinoId }) => !destinoId).flatMap((fijo) => pagosPorVencer({ fijos: [fijo], movimientos }, hoy, hasta)
    .map(({ monto, moneda }) => ({ ...categoriaDeFijo(fijo, movimientos), porPagar: aCRC(monto, moneda, tasaRef) })));
}

function contra(suyos, limite, tope, fijos) {
  const gastado = sumar(suyos, 'monto');
  if (!fijos.length) return limite ? { gastado, tope, queda: tope - gastado } : { gastado };
  const porPagar = sumar(fijos, 'porPagar');
  return { gastado, tope, porPagar, ...(limite?.monto > 0 && { queda: tope - gastado - porPagar, propio: limite.monto }) };
}

const esperado = (fijos) => sumar(fijos, 'monto') + sumar(fijos, 'porPagar');

function contarCategorias(todas, quincenas, gastos, fijos) {
  return todas.map(({ id, presupuesto, subtipos }) => {
    const suyos = gastos.filter(({ categoriaId }) => categoriaId === id);
    const susFijos = fijos.filter(({ categoriaId }) => categoriaId === id);
    const tipos = subtipos.map((tipo) => {
      const de = (lista) => lista.filter(({ subtipoId }) => subtipoId === tipo.id);
      const limite = topeDe(tipo.presupuesto, quincenas);
      return {
        id: tipo.id, ...contra(de(suyos), limite, Math.max(limite?.monto ?? 0, esperado(de(susFijos))), de(susFijos)),
        ...(limite?.dias !== undefined && { dias: limite.dias, precio: tipo.presupuesto.monto }),
      };
    });
    const conTope = subtipos.filter((tipo) => tipo.presupuesto).map((tipo) => topeDe(tipo.presupuesto, quincenas));
    const limite = conTope.length ? { monto: sumar(conTope, 'monto') } : topeDe(presupuesto, quincenas);
    const sueltos = esperado(susFijos.filter(({ subtipoId }) => !subtipos.some((tipo) => tipo.id === subtipoId)));
    const tope = conTope.length ? sumar(tipos, 'tope') + sueltos
      : presupuesto?.alMes ? Math.max(limite.monto, esperado(susFijos)) : (limite?.monto ?? 0) + esperado(susFijos);
    return { id, ...contra(suyos, limite, tope, susFijos), tipos };
  });
}

export function gastosEsperados(estado, periodo, hoy) {
  const { todas, gastos, sinDeudas } = loGastado(estado, periodo, hoy);
  const fijos = [...sinDeudas.filter(({ m }) => m.fijoId), ...fijosPorPagar(estado, periodo, hoy)];
  const categorias = contarCategorias(todas, periodo.quincenas, sinDeudas, fijos);
  const sueltos = fijos.filter(({ categoriaId }) => !todas.some(({ id }) => id === categoriaId));
  const conLimite = new Set(categorias.filter(({ tope, queda }) => tope > 0 && queda !== undefined).map(({ id }) => id));
  return {
    categorias, tope: sumar(categorias, 'tope') + esperado(sueltos), fijos: sumar(sueltos, 'monto'), porPagar: sumar(sueltos, 'porPagar'),
    sinTope: sumar(sinDeudas.filter(({ m, categoriaId }) => !m.fijoId && !conLimite.has(categoriaId)), 'monto'),
    deudas: sumar(gastos, 'monto') - sumar(sinDeudas, 'monto'),
  };
}

function enFila(datos, pagos, { desde, hasta }) {
  const ahora = pagos.filter(({ vence, falta }) => vence <= hasta && (vence >= desde || falta > 0))
    .map((pago) => (pago.vence < desde ? { ...pago, monto: pago.falta } : pago));
  const proximo = pagos.find(({ falta }) => falta > 0);
  if (!ahora.length && !proximo) return [];
  const { numero, vence, monto } = ahora.find(({ falta }) => falta > 0) ?? ahora.at(-1) ?? proximo;
  return [{
    ...datos, numero, vence, monto: ahora.length ? sumar(ahora, 'monto') : monto, falta: sumar(ahora, 'falta'), enPeriodo: ahora.length > 0,
    cadaVez: (proximo ?? ahora.at(-1)).monto,
  }];
}

const deTasaCero = ({ cuentas, movimientos, planes }, periodo, hoy) => cuentas.filter(({ clase }) => clase === 'credito').flatMap((cuenta) => {
  const { planes: suyos, programadas } = resumenTarjeta({ cuenta, movimientos, planes, hoy });
  return suyos.flatMap(({ id, cuotas }) => {
    const { comercio, moneda, plazo } = planes.find((plan) => plan.id === id);
    const pagos = programadas.filter(({ planId }) => planId === id)
      .map(({ corte, numero, monto }) => ({ numero, vence: venceDe(corte, cuenta.diaPago), monto, falta: cuotas.find((cuota) => cuota.corte === corte)?.monto ?? 0 }));
    return enFila({ nombre: comercio || 'Compra a cuotas', moneda, plazo, cuentaId: cuenta.id }, pagos, periodo);
  });
});

const dePrestamos = ({ deudas, movimientos }, periodo, hoy) => deudas.filter(({ clase }) => clase !== 'preste').flatMap((deuda) => {
  const { cuotas, programadas } = verDeuda(deuda, movimientos, hoy, sumarMeses(periodo.hasta, 2, 31));
  const pagos = programadas.map(({ vence, pagado }) => {
    const falta = cuotas.find((cuota) => cuota.vence === vence)?.monto ?? 0;
    return { vence, monto: pagado + falta, falta };
  });
  return enFila({ nombre: deuda.persona, moneda: deuda.moneda }, pagos.filter(({ monto }) => monto > 0), periodo);
});

const deAhorros = ({ cuentas, fijos, movimientos }, periodo, hoy) => fijos.filter(({ destinoId }) => destinoId).flatMap((fijo) => {
  const hechos = movimientos.filter((m) => m.fijoId === fijo.id && m.estado !== 'ignorado' && m.fecha.slice(0, 10) <= hoy)
    .map((m) => ({ vence: m.fecha.slice(0, 10), monto: m.montoDestino ?? m.monto, falta: 0 })).sort((a, b) => a.vence.localeCompare(b.vence));
  const porHacer = pagosPorVencer({ cuentas, fijos: [fijo], movimientos }, hoy, sumarMeses(periodo.hasta, 12, 31)).map(({ vence, monto }) => ({ vence, monto, falta: monto }));
  return enFila({ nombre: fijo.nombre, moneda: fijo.moneda }, [...hechos, ...porHacer], periodo);
});

export function compromisosEsperados(estado, periodo, hoy) {
  const enColones = (filas, campo) => filas.reduce((total, fila) => total + aCRC(fila[campo], fila.moneda, estado.config.tasaRef), 0);
  const cuotas = [...deTasaCero(estado, periodo, hoy), ...dePrestamos(estado, periodo, hoy)];
  const ahorros = deAhorros(estado, periodo, hoy);
  return { cuotas, ahorros, alMes: enColones(cuotas, 'cadaVez'), tope: enColones([...cuotas, ...ahorros].filter(({ enPeriodo }) => enPeriodo), 'monto') };
}

function nivelesDe({ tope, gastado }, suyos) {
  const niveles = suyos.every(({ dias, alMes }) => !dias && !alMes) ? [[80, Math.ceil(tope * 0.8)], [100, tope]] : [[100, tope + 1]];
  return niveles.map(([nivel, limite]) => ({ nivel, resta: limite - gastado }));
}

export function umbrales(estado, periodo, hoy) {
  const { todas, sinDeudas } = loGastado(estado, periodo, hoy);
  const definidas = new Map(todas.map((categoria) => [categoria.id, categoria]));
  const propios = sinDeudas.filter((gasto) => !gasto.m.fijoId || topeQueLoCuenta(todas, gasto)?.alMes);
  return contarCategorias(todas, periodo.quincenas, propios, []).filter(({ tope }) => tope > 0).flatMap(({ id: categoriaId, tipos, ...suma }) => {
    const { presupuesto, subtipos } = definidas.get(categoriaId);
    const presupuestoDe = (tipo) => subtipos.find(({ id }) => id === tipo.id).presupuesto;
    const conTope = tipos.filter(({ tope }) => tope > 0);
    const topes = [
      [{ categoriaId, ...suma }, conTope.length ? conTope.map(presupuestoDe) : [presupuesto]],
      ...(conTope.length > 1 ? conTope.map(({ id: subtipoId, ...tipo }) => [{ categoriaId, subtipoId, ...tipo }, [presupuestoDe({ id: subtipoId })]]) : []),
    ];
    return topes.flatMap(([tope, suyos]) => nivelesDe(tope, suyos).map((nivel) => ({ ...tope, ...nivel })));
  });
}

export function presupuestos(estado, periodo, hoy) {
  const { categorias: todas, tope, fijos, deudas } = gastosEsperados(estado, periodo, hoy);
  const categorias = todas.filter((suya) => suya.tope > 0).sort((a, b) => usado(b) - usado(a));
  return { categorias, gastado: sumar(categorias, 'gastado'), tope, queda: sumar(categorias, 'queda'), fijos, deudas };
}

export function tiposDeIngreso({ categorias, config: { quincena, tasaRef } }) {
  const { subtipos } = categoriasDe(categorias).find(({ id }) => id === INGRESOS);
  const conSalario = subtipos.some(({ id }) => id === SALARIO) ? subtipos : [{ id: SALARIO, nombre: 'Salario' }, ...subtipos];
  return conSalario.map((tipo) => (tipo.id === SALARIO
    ? { id: SALARIO, nombre: tipo.nombre, ...(quincena && { presupuesto: { monto: aCRC(quincena.monto, quincena.moneda, tasaRef) } }) }
    : tipo));
}

export function ingresosEsperados(estado, { desde, hasta, quincenas }, hoy) {
  const ingresos = ingresosDe(estado, desde, hasta < hoy ? hasta : hoy);
  const entro = sumar(ingresos, 'monto');
  const tipos = tiposDeIngreso(estado).map(({ id, nombre, presupuesto }) => {
    const tope = topeDe(presupuesto, quincenas);
    return { id, nombre, entro: sumar(ingresos.filter(({ m }) => m.categoriaId === INGRESOS && m.subtipoId === id), 'monto'), ...(tope && { tope: tope.monto }) };
  });
  const resto = entro - sumar(tipos, 'entro');
  return { tipos: [...tipos, ...(resto ? [{ nombre: 'Sin tipo', entro: resto }] : [])], entro, tope: sumar(tipos, 'tope') };
}
