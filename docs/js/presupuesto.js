import { DEUDAS, gastosDe, ingresosDe, nombreDeDeuda } from './analisis.js';
import { categoriaDeFijo, pagosPorVencer, verDeuda } from './deudas.js';
import { aCRC } from './dinero.js';
import { eventosDe, fijosAlDia, gastadoEn } from './eventos.js';
import { sumarDias, sumarMeses } from './fechas.js';
import { saleDe } from './movimientos.js';
import { categoriasDe } from './registro.js';
import { historialDeCuotas } from './tarjeta.js';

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
  const deFecha = new Set(eventosDe(estado, hoy).map(({ id }) => id));
  const todas = categoriasDe(estado.categorias).filter(({ id }) => id !== INGRESOS);
  const gastos = gastosDe({ ...estado, planes: [] }, desde, hasta < hoy ? hasta : hoy);
  const conSuFijo = (gasto) => {
    const fijo = estado.fijos.find((suyo) => saleDe(suyo, gasto.m));
    const ajeno = fijo && topeQueLoCuenta(todas, categoriaDeFijo(fijo, estado.movimientos)) !== topeQueLoCuenta(todas, gasto);
    return { ...gasto, esFijo: Boolean(fijo || gasto.m.fijoId), ajeno };
  };
  return { todas, gastos: gastos.filter(({ m, categoriaId }) => categoriaId !== DEUDAS && !m.deudaId && !deFecha.has(m.apartadoId)).map(conSuFijo) };
}

function fijosPorPagar(estado, { desde, hasta }, hoy) {
  const { movimientos, dolar, config: { tasaRef } } = estado;
  if (hasta < hoy) return [];
  return fijosAlDia(estado, hoy).filter(({ destinoId }) => !destinoId).flatMap((fijo) => pagosPorVencer({ fijos: [fijo], movimientos, dolar }, hoy, hasta)
    .filter(({ vence }) => desde <= hoy || vence >= desde).map(({ monto, moneda }) => ({ ...categoriaDeFijo(fijo, movimientos), porPagar: aCRC(monto, moneda, tasaRef) })));
}

function contra(suyos, limite, tope, fijos) {
  const gastado = sumar(suyos, 'monto');
  if (!fijos.length) return limite ? { gastado, tope, queda: tope - gastado } : { gastado };
  const porPagar = sumar(fijos, 'porPagar');
  return { gastado, tope, porPagar, ...(limite?.monto > 0 && { queda: tope - gastado - porPagar, propio: limite.monto }) };
}

const esperado = (fijos) => sumar(fijos, 'monto') + sumar(fijos, 'porPagar');
const conFijos = (limite, fijos) => Math.max(limite, esperado(fijos.filter(({ ajeno }) => !ajeno))) + esperado(fijos.filter(({ ajeno }) => ajeno));

function contarCategorias(todas, quincenas, gastos, fijos) {
  return todas.map(({ id, presupuesto, subtipos }) => {
    const suyos = gastos.filter(({ categoriaId }) => categoriaId === id);
    const susFijos = fijos.filter(({ categoriaId }) => categoriaId === id);
    const tipos = subtipos.map((tipo) => {
      const de = (lista) => lista.filter(({ subtipoId }) => subtipoId === tipo.id);
      const limite = topeDe(tipo.presupuesto, quincenas);
      return {
        id: tipo.id, ...contra(de(suyos), limite, conFijos(limite?.monto ?? 0, de(susFijos)), de(susFijos)),
        ...(limite?.dias !== undefined && { dias: limite.dias, precio: tipo.presupuesto.monto }),
      };
    });
    const conTope = subtipos.filter((tipo) => tipo.presupuesto).map((tipo) => topeDe(tipo.presupuesto, quincenas));
    const limite = conTope.length ? { monto: sumar(conTope, 'monto') } : topeDe(presupuesto, quincenas);
    const sueltos = esperado(susFijos.filter(({ subtipoId }) => !subtipos.some((tipo) => tipo.id === subtipoId)));
    const tope = conTope.length ? sumar(tipos, 'tope') + sueltos
      : presupuesto?.alMes ? conFijos(limite.monto, susFijos) : (limite?.monto ?? 0) + esperado(susFijos);
    return { id, ...contra(suyos, limite, tope, susFijos), tipos };
  });
}

export function gastosEsperados(estado, periodo, hoy) {
  const { todas, gastos } = loGastado(estado, periodo, hoy);
  const fijos = [...gastos.filter(({ esFijo }) => esFijo), ...fijosPorPagar(estado, periodo, hoy)];
  const categorias = contarCategorias(todas, periodo.quincenas, gastos, fijos);
  const sueltos = fijos.filter(({ categoriaId }) => !todas.some(({ id }) => id === categoriaId));
  const conLimite = new Set(categorias.filter(({ tope, queda }) => tope > 0 && queda !== undefined).map(({ id }) => id));
  return {
    categorias, tope: sumar(categorias, 'tope') + esperado(sueltos), fijos: sumar(sueltos, 'monto'), porPagar: sumar(sueltos, 'porPagar'),
    sinTope: sumar(gastos.filter(({ esFijo, categoriaId }) => !esFijo && !conLimite.has(categoriaId)), 'monto'),
  };
}

function enFila({ cadaVez, ...datos }, pagos, { desde, hasta }) {
  const enElla = ({ fecha }) => fecha >= desde && fecha <= hasta;
  const hechos = pagos.filter((pago) => pago.hechos.some(enElla));
  const pendientes = pagos.filter(({ falta }) => falta > 0);
  const ahora = pendientes.filter(({ vence }) => vence <= hasta);
  if (!hechos.length && !pendientes.length) return [];
  const completas = hechos.filter(({ falta }) => !falta);
  const { numero, vence, tasa, falta: suya } = ahora[0] ?? completas.at(-1) ?? hechos.at(-1) ?? pendientes[0];
  const pagado = sumar(hechos.flatMap((pago) => pago.hechos.filter(enElla)), 'monto');
  const falta = sumar(ahora, 'falta');
  return [{
    ...datos, numero, vence, ...(tasa && { tasa }), monto: pagado + falta || suya, pagado, falta, completas: completas.length, enPeriodo: pagado + falta > 0,
    cadaVez: cadaVez ?? (pendientes[0] ?? hechos.at(-1)).monto,
  }];
}

const deTasaCero = ({ cuentas, movimientos, planes, dolar }, periodo, hoy) => cuentas.filter(({ clase }) => clase === 'credito')
  .flatMap((cuenta) => [...Map.groupBy(historialDeCuotas({ cuenta, movimientos, planes, hoy, dolar }), ({ plan }) => plan)])
  .flatMap(([plan, cuotas]) => enFila({ nombre: nombreDeDeuda({ planes }, plan.id), moneda: cuotas[0].moneda, plazo: plan.plazo, cuentaId: plan.cuentaId }, cuotas, periodo));

const yaHecho = ({ fecha, monto }) => ({ vence: fecha.slice(0, 10), monto, falta: 0, hechos: [{ fecha: fecha.slice(0, 10), monto }] });
const porHacer = ({ vence, monto }) => ({ vence, monto, falta: monto, hechos: [] });

const dePrestamos = ({ deudas, movimientos }, periodo, hoy) => deudas.filter(({ clase }) => clase !== 'preste').flatMap((deuda) => {
  const abonos = movimientos.filter((m) => m.tipo === 'abono_mio' && m.deudaId === deuda.id && m.estado !== 'ignorado' && m.fecha.slice(0, 10) <= hoy);
  const { cuotas } = verDeuda(deuda, movimientos, hoy, sumarMeses(periodo.hasta, 2, 31));
  return enFila({ nombre: deuda.persona, moneda: deuda.moneda, cadaVez: deuda.cuota ?? 0 }, [...abonos.map(yaHecho), ...cuotas.map(porHacer)], periodo);
});

const deAhorros = ({ cuentas, fijos, movimientos }, periodo, hoy) => fijos.filter(({ destinoId }) => destinoId).flatMap((fijo) => {
  const aportes = movimientos.filter((m) => m.fijoId === fijo.id && m.estado !== 'ignorado' && m.fecha.slice(0, 10) <= hoy).map((m) => ({ ...m, monto: m.montoDestino ?? m.monto }));
  const pagos = pagosPorVencer({ cuentas, fijos: [fijo], movimientos }, hoy, sumarMeses(periodo.hasta, 12, 31));
  return enFila({ nombre: fijo.nombre, moneda: fijo.moneda }, [...aportes.map(yaHecho), ...pagos.map(porHacer)], periodo);
});

const deFechas = (estado, { desde, hasta }, hoy) => eventosDe(estado, hoy).flatMap(({ id, nombre, fecha, queda }) => {
  const gastado = gastadoEn(estado, id, desde, hasta < hoy ? hasta : hoy);
  const falta = fecha >= hoy && fecha >= desde && fecha <= hasta ? queda : 0;
  return gastado + falta > 0 ? [{ id, nombre, fecha, gastado, falta, monto: gastado + falta }] : [];
});

export function compromisosEsperados(estado, periodo, hoy) {
  const enColones = (filas, campo) => filas.reduce((total, fila) => total + aCRC(fila[campo], fila.moneda, estado.config.tasaRef), 0);
  const cuotas = [...deTasaCero(estado, periodo, hoy), ...dePrestamos(estado, periodo, hoy)];
  const ahorros = deAhorros(estado, periodo, hoy);
  const fechas = deFechas(estado, periodo, hoy);
  return {
    cuotas, ahorros, fechas, alMes: enColones(cuotas, 'cadaVez'), falta: enColones(cuotas, 'falta'),
    tope: enColones([...cuotas, ...ahorros].filter(({ enPeriodo }) => enPeriodo), 'monto') + sumar(fechas, 'monto'),
  };
}

function nivelesDe({ tope, gastado }, suyos) {
  const niveles = suyos.every(({ dias, alMes }) => !dias && !alMes) ? [[80, Math.ceil(tope * 0.8)], [100, tope]] : [[100, tope + 1]];
  return niveles.map(([nivel, limite]) => ({ nivel, resta: limite - gastado }));
}

export function umbrales(estado, periodo, hoy) {
  const { todas, gastos } = loGastado(estado, periodo, hoy);
  const definidas = new Map(todas.map((categoria) => [categoria.id, categoria]));
  const propios = gastos.filter((gasto) => !gasto.esFijo || (!gasto.ajeno && topeQueLoCuenta(todas, gasto)?.alMes));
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
  const { categorias: todas, tope, fijos } = gastosEsperados(estado, periodo, hoy);
  const categorias = todas.filter((suya) => suya.tope > 0).sort((a, b) => usado(b) - usado(a));
  return { categorias, gastado: sumar(categorias, 'gastado'), tope, queda: sumar(categorias, 'queda'), fijos };
}

export function tiposDeIngreso({ categorias, config: { quincena, tasaRef } }) {
  const { subtipos } = categoriasDe(categorias).find(({ id }) => id === INGRESOS) ?? { subtipos: [] };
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
