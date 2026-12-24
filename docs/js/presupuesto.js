import { gastosDe } from './analisis.js';
import { sumarDias } from './fechas.js';
import { categoriasDe } from './registro.js';

const sumar = (lista, campo) => lista.reduce((total, objeto) => total + (objeto[campo] ?? 0), 0);
const usado = ({ gastado, tope }) => gastado / Math.max(tope, 1);
const diaDeLaSemana = (fecha) => new Date(`${fecha}T00:00Z`).getUTCDay();

function contarDias({ desde, hasta }, dias) {
  let cuenta = 0;
  for (let dia = desde; dia <= hasta; dia = sumarDias(dia, 1)) if (dias.includes(diaDeLaSemana(dia))) cuenta += 1;
  return cuenta;
}

export function topeDe(presupuesto, quincenas) {
  if (!presupuesto) return null;
  const { monto, dias } = presupuesto;
  if (!dias) return { monto: monto * quincenas.length };
  const cuantos = quincenas.reduce((total, quincena) => total + contarDias(quincena, dias), 0);
  return { monto: monto * cuantos, dias: cuantos };
}

export function presupuestos(estado, { desde, hasta, quincenas }, hoy) {
  const gastos = gastosDe(estado, desde, hasta < hoy ? hasta : hoy);
  const propios = gastos.filter(({ m }) => !m?.fijoId);
  const contra = (tope, gastado) => (tope ? { gastado, tope: tope.monto, queda: tope.monto - gastado } : { gastado });
  const categorias = categoriasDe(estado.categorias).map(({ id, presupuesto, subtipos }) => {
    const suyos = propios.filter(({ categoriaId }) => categoriaId === id);
    const tipos = subtipos.map((tipo) => {
      const tope = topeDe(tipo.presupuesto, quincenas);
      const gastado = sumar(suyos.filter(({ subtipoId }) => subtipoId === tipo.id), 'monto');
      return { id: tipo.id, ...contra(tope, gastado), ...(tope?.dias !== undefined && { dias: tope.dias, precio: tipo.presupuesto.monto }) };
    });
    const conTope = tipos.filter(({ tope }) => tope !== undefined);
    const tope = conTope.length ? { monto: sumar(conTope, 'tope') } : topeDe(presupuesto, quincenas);
    return { id, ...contra(tope, sumar(suyos, 'monto')), tipos };
  }).filter(({ tope }) => tope !== undefined).sort((a, b) => usado(b) - usado(a));
  return {
    categorias, gastado: sumar(categorias, 'gastado'), tope: sumar(categorias, 'tope'), queda: sumar(categorias, 'queda'),
    fijos: sumar(gastos.filter(({ m }) => m?.fijoId), 'monto'),
  };
}
