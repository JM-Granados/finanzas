import { gastosDe, ingresosDe } from './analisis.js';
import { aCRC } from './dinero.js';
import { sumarDias } from './fechas.js';
import { categoriasDe } from './registro.js';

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

function esDeUnaVezAlMes(categorias, { categoriaId, subtipoId }) {
  const categoria = categorias.find(({ id }) => id === categoriaId);
  const conTope = categoria?.subtipos.filter(({ presupuesto }) => presupuesto) ?? [];
  const suyo = conTope.length ? conTope.find(({ id }) => id === subtipoId) : categoria;
  return Boolean(suyo?.presupuesto?.alMes);
}

export function gastosEsperados(estado, { desde, hasta, quincenas }, hoy) {
  const todas = categoriasDe(estado.categorias).filter(({ id }) => id !== INGRESOS);
  const gastos = gastosDe(estado, desde, hasta < hoy ? hasta : hoy);
  const sinDeudas = gastos.filter(({ m, plan }) => !plan && m.tipo === 'gasto' && !m.deudaId);
  const propios = sinDeudas.filter((gasto) => !gasto.m.fijoId || esDeUnaVezAlMes(todas, gasto));
  const contra = (tope, gastado) => (tope ? { gastado, tope: tope.monto, queda: tope.monto - gastado } : { gastado });
  const categorias = todas.map(({ id, presupuesto, subtipos }) => {
    const suyos = propios.filter(({ categoriaId }) => categoriaId === id);
    const tipos = subtipos.map((tipo) => {
      const tope = topeDe(tipo.presupuesto, quincenas);
      const gastado = sumar(suyos.filter(({ subtipoId }) => subtipoId === tipo.id), 'monto');
      return { id: tipo.id, ...contra(tope, gastado), ...(tope?.dias !== undefined && { dias: tope.dias, precio: tipo.presupuesto.monto }) };
    });
    const tope = tipos.some((tipo) => tipo.tope !== undefined) ? { monto: sumar(tipos, 'tope') } : topeDe(presupuesto, quincenas);
    return { id, ...contra(tope, sumar(suyos, 'monto')), tipos };
  });
  return {
    categorias, tope: sumar(categorias, 'tope'),
    fijos: sumar(sinDeudas, 'monto') - sumar(propios, 'monto'), deudas: sumar(gastos, 'monto') - sumar(sinDeudas, 'monto'),
  };
}

function nivelesDe({ tope, gastado }, suyos) {
  const niveles = suyos.every(({ dias, alMes }) => !dias && !alMes) ? [[80, Math.ceil(tope * 0.8)], [100, tope]] : [[100, tope + 1]];
  return niveles.map(([nivel, limite]) => ({ nivel, resta: limite - gastado }));
}

export function umbrales(estado, periodo, hoy) {
  const definidas = new Map(categoriasDe(estado.categorias).map((categoria) => [categoria.id, categoria]));
  return gastosEsperados(estado, periodo, hoy).categorias.filter(({ tope }) => tope > 0).flatMap(({ id: categoriaId, tipos, ...suma }) => {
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
