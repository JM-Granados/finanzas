import { ICONOS } from '../iconos.js';
import { elegirPeriodo } from '../periodos.js';
import { topeDe } from '../presupuesto.js';
import { borrarCategoria, categoriaDesde, categoriasDe, guardarCategoria, leerMonto, seUsaAlLeerCorreos, usosDeCategoria } from '../registro.js';
import {
  accion, cabeceraHoja, campo, comoTexto, dinero, entrada, formulario, grupo, h, insignia, monto, muestrario, plegable, renglon, segmentos, selector, subtitulo,
} from '../ui.js';
import { iconoDeCategoria, porDias, rangoDe } from './comunes.js';

const COLORES = [
  ['menta', 'Menta'], ['azul', 'Azul'], ['morado', 'Morado'], ['rosa', 'Rosa'], ['rojo', 'Rojo'], ['naranja', 'Naranja'], ['amarillo', 'Amarillo'], ['verde', 'Verde'], ['gris', 'Gris'],
];
const MODOS = [['no', 'Sin tope'], ['quincena', 'Quincena'], ['dia', 'Por día']];
const DIAS = [[1, 'L', 'Lunes'], [2, 'K', 'Martes'], [3, 'M', 'Miércoles'], [4, 'J', 'Jueves'], [5, 'V', 'Viernes'], [6, 'S', 'Sábado'], [0, 'D', 'Domingo']];
const SIN_TOPES = 'ingresos';

const sumar = (lista) => lista.reduce((total, tope) => total + tope.monto, 0);

function topeDeCategoria({ subtipos, presupuesto }, quincenas) {
  const topes = subtipos.map((tipo) => topeDe(tipo.presupuesto, quincenas)).filter(Boolean);
  return topes.length ? { monto: sumar(topes) } : topeDe(presupuesto, quincenas);
}

export function categorias({ estado, hoy, volver }) {
  const { periodo } = elegirPeriodo(estado, 'quincena', undefined, hoy);
  const todas = categoriasDe(estado.categorias).map((categoria) => ({ categoria, tope: topeDeCategoria(categoria, periodo.quincenas) }));
  const topes = todas.map(({ tope }) => tope).filter(Boolean);
  return [
    cabeceraHoja('Categorías', volver, { icono: 'caret-left', texto: 'Volver' }),
    h('p', { class: 'nota' }, topes.length
      ? `Tu presupuesto de esta quincena, del ${rangoDe(periodo)}, es de ${dinero(sumar(topes))}.`
      : 'Toca una categoría para cambiarla o ponerle un tope por quincena.'),
    grupo(
      todas.map(({ categoria, tope }) => {
        const [icono, color] = iconoDeCategoria(categoria);
        return renglon({
          icono, color, titulo: categoria.nombre, detalle: categoria.subtipos.map(({ nombre }) => nombre).join(', '),
          valor: tope && dinero(tope.monto), href: `#categoria/${categoria.id}`,
        });
      }),
      renglon({ icono: 'plus', color: 'menta', titulo: 'Agregar categoría', href: '#categoria/nueva' })),
  ];
}

export function categoria(ctx, id) {
  const { estado, hoy, guardar, volver } = ctx;
  const previa = categoriasDe(estado.categorias).find((c) => c.id === id);
  const { periodo } = elegirPeriodo(estado, 'quincena', undefined, hoy);
  const conTopes = id !== SIN_TOPES;
  const [icono, color] = iconoDeCategoria(previa);
  const filas = [];
  const lista = h('div', null);
  const general = campo('Tope de toda la categoría', monto('monto', { value: comoTexto(previa?.presupuesto?.monto), placeholder: 'Sin tope' }));
  const total = h('p', { class: 'nota' });

  const aspecto = plegable({ icono, color, titulo: 'Ícono y color' },
    muestrario('color', COLORES, color, ([valor]) => h('span', { class: `insignia ${valor}` })),
    muestrario('icono', ICONOS, icono, ([valor]) => insignia(valor, color)));
  const verAspecto = () => {
    const elegido = (nombre) => aspecto.querySelector(`[name=${nombre}]:checked`).value;
    aspecto.querySelector('summary .insignia').replaceWith(insignia(elegido('icono'), elegido('color')));
    for (const muestra of aspecto.querySelectorAll('.icono .insignia')) muestra.className = `insignia ${elegido('color')}`;
  };
  aspecto.addEventListener('change', verAspecto);

  const ver = () => {
    const topes = filas.map((fila) => fila.ver()).filter(Boolean);
    general.hidden = !conTopes || topes.length > 0;
    total.hidden = !conTopes || !topes.length;
    total.textContent = `En esta quincena, del ${rangoDe(periodo)}, suman ${dinero(sumar(topes))}.`;
  };
  const agregar = (tipo) => {
    const fila = filaDeTipo(tipo, filas.length, periodo.quincenas, conTopes, () => {
      filas.splice(filas.indexOf(fila), 1);
      fila.nodo.remove();
      ver();
    });
    filas.push(fila);
    lista.append(fila.nodo);
    return fila;
  };
  previa?.subtipos.forEach(agregar);

  const form = formulario('Guardar', async (datos) => {
    const nueva = categoriaDesde(previa, { ...datos, monto: general.hidden ? '' : datos.monto, tipos: filas.map((fila) => fila.leer()) });
    await guardar(guardarCategoria(estado, nueva));
    volver();
  },
  grupo(campo('Nombre', entrada('nombre', { value: previa?.nombre ?? '', placeholder: 'Mascotas' })), aspecto),
  subtitulo(conTopes ? 'Tipos y topes' : 'Tipos'),
  h('div', { class: 'grupo' }, lista, renglonDeAgregar(() => {
    const fila = agregar({});
    fila.nodo.open = true;
    fila.nodo.querySelector('input').focus();
  })),
  total, grupo(general));
  general.parentNode.hidden = !conTopes;
  form.addEventListener('input', ver);
  form.addEventListener('change', ver);
  ver();

  return [
    cabeceraHoja(previa ? previa.nombre : 'Nueva categoría', volver, { icono: 'x', texto: 'Cancelar' }),
    form,
    previa && (seUsaAlLeerCorreos(previa.id)
      ? h('p', { class: 'nota' }, 'Puedes cambiarla, pero no eliminarla: la app la usa para clasificar tus correos.')
      : eliminar(ctx, previa)),
  ];
}

const renglonDeAgregar = (alTocar) => h('button', { type: 'button', class: 'renglon nuevo-renglon', onclick: alTocar },
  insignia('plus', 'menta'), h('span', { class: 'titulo' }, 'Agregar tipo'));

function filaDeTipo({ id, nombre = '', presupuesto }, numero, quincenas, conTopes, alQuitar) {
  const texto = entrada('nombre-tipo', { value: nombre, placeholder: 'Uber' });
  const precio = monto('monto-tipo', { value: comoTexto(presupuesto?.monto), placeholder: '0' });
  const modo = segmentos(`modo-${numero}`, MODOS, presupuesto ? (presupuesto.dias ? 'dia' : 'quincena') : 'no');
  const dias = h('div', { class: 'fichas dias', role: 'group', 'aria-label': 'Días' }, DIAS.map(([valor, letra, dia]) => h('label', null,
    h('input', { type: 'checkbox', value: valor, checked: presupuesto?.dias?.includes(valor), 'aria-label': dia }), h('span', null, letra))));
  const cuanto = campo('Monto', precio);
  const nota = h('p', { class: 'nota' });
  const nodo = plegable({ titulo: nombre || 'Tipo nuevo', detalle: conTopes && ' ' },
    grupo(campo('Nombre', texto)),
    conTopes && [modo, grupo(cuanto), dias, nota],
    accion('Quitar este tipo', alQuitar, 'peligro'));

  const elegido = () => modo.querySelector(':checked').value;
  const marcados = () => [...dias.querySelectorAll(':checked')].map(({ value }) => Number(value));
  const leer = () => ({
    id, nombre: texto.value,
    ...(conTopes && elegido() !== 'no' && { monto: precio.value, ...(elegido() === 'dia' && { dias: marcados() }) }),
  });
  const ver = () => {
    nodo.querySelector('summary .titulo').textContent = texto.value.trim() || 'Tipo nuevo';
    if (!conTopes) return null;
    const porDia = elegido() === 'dia';
    cuanto.hidden = elegido() === 'no';
    cuanto.parentNode.hidden = cuanto.hidden;
    dias.hidden = !porDia;
    cuanto.querySelector('.etiqueta').textContent = porDia ? 'Cada día gasto' : 'Cada quincena';
    let valor = 0;
    try {
      valor = leerMonto(precio.value);
    } catch {
      valor = 0;
    }
    const tope = elegido() !== 'no' && valor > 0 ? topeDe({ monto: valor, ...(porDia && { dias: marcados() }) }, quincenas) : null;
    nota.hidden = !porDia || !tope?.dias;
    if (!nota.hidden) nota.textContent = `Esta quincena trae ${porDias({ dias: tope.dias, precio: valor })} = ${dinero(tope.monto)}.`;
    nodo.querySelector('summary small').textContent = !tope ? 'Sin tope' : porDia ? `${porDias({ dias: tope.dias, precio: valor })} esta quincena` : `${dinero(tope.monto)} por quincena`;
    return tope;
  };
  return { nodo, leer, ver };
}

function eliminar(ctx, previa) {
  const { estado, guardar, volver } = ctx;
  const usos = usosDeCategoria(estado, previa.id);
  const borrar = async (destinoId) => {
    if (!confirm(`¿Eliminar ${previa.nombre}?`)) return;
    await guardar(borrarCategoria(estado, previa.id, destinoId));
    volver();
  };
  if (!usos) return accion('Eliminar categoría', () => borrar(), 'peligro');
  const destino = selector('destino', categoriasDe(estado.categorias).filter(({ id }) => id !== previa.id).map(({ id, nombre }) => [id, nombre]));
  return grupo(plegable({ titulo: 'Eliminar categoría', detalle: usos === 1 ? 'Se usa 1 vez' : `Se usa ${usos} veces` },
    h('p', { class: 'nota' }, 'Lo que tiene pasa a otra categoría. No se pierde ningún movimiento.'),
    grupo(campo('Pasarlo a', destino)),
    accion('Eliminar y pasar todo', () => borrar(destino.value), 'peligro')));
}
