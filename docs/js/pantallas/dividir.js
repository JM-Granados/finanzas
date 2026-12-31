import { entra } from '../movimientos.js';
import { INGRESOS } from '../presupuesto.js';
import { categoriasDe, leerMonto, tiposDeParte } from '../registro.js';
import { dividir as repartir, quitarDivision, sePuedeDividir, sugerirDivision } from '../revision.js';
import {
  accion, cabeceraHoja, campo, comoTexto, diaCercano, dinero, entrada, formulario, grupo, h, monto, renglon, selector,
} from '../ui.js';
import { eleccionDeFuente, rotulo, signo } from './comunes.js';

const DE_PASO = 'de_paso';

const leer = (texto) => {
  try {
    return leerMonto(texto);
  } catch {
    return 0;
  }
};

export function dividir({ estado, hoy, guardar, volver }, id) {
  const m = estado.movimientos.find((otro) => otro.id === id);
  const cabeza = cabeceraHoja('Dividir', volver, { icono: 'x', texto: 'Cancelar' });
  if (!m || !sePuedeDividir(estado, m)) return [cabeza, h('p', { class: 'nota' }, 'Este movimiento no se puede dividir.')];

  const [propio, dePaso] = tiposDeParte(entra(m) ? 'ingreso' : 'gasto');
  const entro = !m.partes && sugerirDivision(estado, m);
  const categorias = categoriasDe(estado.categorias).filter((categoria) => (categoria.id === INGRESOS) === entra(m));
  const opciones = [['', 'Elige'], [DE_PASO, 'De paso'], ...categorias.flatMap((categoria) => [
    [categoria.id, categoria.nombre], ...categoria.subtipos.map((tipo) => [`${categoria.id}/${tipo.id}`, `${categoria.nombre} · ${tipo.nombre}`])])];
  const queEs = ({ tipo, categoriaId, subtipoId }) => (tipo?.startsWith(DE_PASO) ? DE_PASO : [categoriaId, subtipoId].filter(Boolean).join('/'));

  const partes = [];
  const lista = h('div', null);
  const cuenta = h('p', { class: 'nota', role: 'status' });
  const falta = () => m.monto - partes.reduce((total, parte) => total + leer(parte.monto.value), 0);
  const contar = () => {
    const resta = falta();
    cuenta.classList.toggle('mal', resta !== 0);
    cuenta.textContent = resta ? `${resta > 0 ? 'Faltan' : 'Sobran'} ${dinero(Math.abs(resta), m.moneda)} por repartir.` : `Todo repartido: suma ${dinero(m.monto, m.moneda)}.`;
    for (const parte of partes) parte.quitar.hidden = partes.length < 3;
  };
  const completar = () => {
    const vacias = partes.filter((parte) => !parte.monto.value.trim());
    if (vacias.length === 1 && falta() > 0) vacias[0].monto.value = comoTexto(falta());
    contar();
  };
  const agregar = (previa = {}) => {
    const verFuente = () => parte.fuente.ajustar(propio === 'gasto' && parte.que.value !== DE_PASO);
    const parte = {
      monto: monto('monto', { value: comoTexto(previa.monto), placeholder: '0', required: true }),
      que: selector('que', opciones, opciones.some(([valor]) => valor === queEs(previa)) ? queEs(previa) : ''),
      fuente: eleccionDeFuente(estado, hoy, { id: m.id, apartadoId: previa.apartadoId }),
      descripcion: entrada('descripcion', { value: previa.descripcion ?? '', placeholder: 'Opcional' }),
      quitar: accion('Quitar esta parte', () => {
        partes.splice(partes.indexOf(parte), 1);
        parte.nodo.remove();
        contar();
      }, 'peligro'),
    };
    parte.que.addEventListener('change', () => {
      const [categoriaId, subtipoId] = parte.que.value.split('/');
      parte.fuente.proponer({ categoriaId, subtipoId });
      verFuente();
    });
    verFuente();
    parte.nodo = grupo(
      campo('Monto', parte.monto, { icono: 'coins', color: 'amarillo' }),
      campo('Qué fue', parte.que, { icono: 'tag', color: 'morado' }),
      parte.fuente.campo,
      campo('Descripción', parte.descripcion, { icono: 'note-pencil', color: 'gris' }),
      parte.quitar);
    partes.push(parte);
    lista.append(parte.nodo);
  };

  const sinRepartir = entro ? [{ tipo: dePaso, monto: entro.monto }, { ...m, tipo: propio, monto: m.monto - entro.monto, descripcion: undefined }]
    : [{ ...m, monto: undefined, descripcion: undefined }, {}];
  for (const parte of m.partes?.map((suya) => ({ apartadoId: m.apartadoId, ...suya })) ?? sinRepartir) agregar(parte);
  contar();

  const form = formulario('Guardar', async () => {
    const elegidas = partes.map((parte) => {
      const [categoriaId, subtipoId] = parte.que.value.split('/');
      const descripcion = parte.descripcion.value.trim();
      const apartadoId = parte.fuente.elegida();
      if (!categoriaId) throw new Error('Elige qué fue cada parte.');
      return {
        monto: leer(parte.monto.value),
        ...(categoriaId === DE_PASO ? { tipo: dePaso } : { tipo: propio, categoriaId, ...(subtipoId && { subtipoId }), ...(propio === 'gasto' && apartadoId && { apartadoId }) }),
        ...(descripcion && { descripcion }),
      };
    });
    await guardar(repartir(estado, m, elegidas, hoy));
    volver();
  },
  lista,
  accion('Agregar otra parte', () => {
    agregar({ monto: falta() > 0 ? falta() : undefined });
    contar();
  }),
  cuenta);
  form.addEventListener('input', contar);
  form.addEventListener('change', completar);

  return [
    cabeza,
    grupo(renglon({ ...rotulo(estado, { ...m, partes: undefined, estado: 'ok' }), detalle: `${diaCercano(m.fecha.slice(0, 10), hoy)}, ${m.fecha.slice(11, 16)}`, valor: `${signo(m)}${dinero(m.monto, m.moneda)}` })),
    h('p', { class: 'nota' }, entro
      ? `Los ${dinero(entro.monto, entro.moneda)} que entraron antes quedan de paso. Dime en qué fue el resto.`
      : `Reparte el monto. Lo que no era tuyo va como De paso y no cuenta como ${propio}.`),
    form,
    m.partes && accion('Quitar división', async () => {
      await guardar(quitarDivision(m));
      volver();
    }, 'peligro'),
  ];
}
