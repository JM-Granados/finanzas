import { ICONOS } from '../iconos.js';
import { elegirPeriodo } from '../periodos.js';
import { gastosEsperados, INGRESOS, ingresosEsperados, SALARIO, tiposDeIngreso, topeDe } from '../presupuesto.js';
import { borrarCategoria, categoriaDesde, categoriasDe, comerciosDe, guardarCategoria, guardarComercios, leerMonto, seUsaAlLeerCorreos, usosDeCategoria } from '../registro.js';
import {
  accion, cabeceraHoja, campo, comoTexto, dinero, enlace, entrada, formulario, grupo, h, insignia, monto, muestrario, plegable, renglon, selector, subtitulo,
} from '../ui.js';
import { iconoDeCategoria, modoDePeriodo, porDias, rangoDe, selectorDePeriodo, tituloDePeriodo } from './comunes.js';

const COLORES = [
  ['menta', 'Menta'], ['azul', 'Azul'], ['morado', 'Morado'], ['rosa', 'Rosa'], ['rojo', 'Rojo'], ['naranja', 'Naranja'], ['amarillo', 'Amarillo'], ['verde', 'Verde'], ['gris', 'Gris'],
];
const MODOS = {
  gasto: [['no', 'Sin tope'], ['quincena', 'Cada quincena'], ['dia', 'Por día'], ['mes', 'Una vez al mes']],
  ingreso: [['no', 'Sin monto'], ['quincena', 'Cada quincena'], ['mes', 'Una vez al mes']],
};
const PAGOS = [['30', 'Fin de mes'], ['15', 'Del 15']];
const DIAS = [[1, 'L', 'Lunes'], [2, 'K', 'Martes'], [3, 'M', 'Miércoles'], [4, 'J', 'Jueves'], [5, 'V', 'Viernes'], [6, 'S', 'Sábado'], [0, 'D', 'Domingo']];

const suma = (presupuestos, { quincenas }) => presupuestos.reduce((total, presupuesto) => total + topeDe(presupuesto, quincenas).monto, 0);

function avance(verbo, hecho, tope, vacio) {
  const lleva = `${verbo} ${dinero(hecho)}`;
  if (tope) return lleva;
  const falta = tope === 0 ? 'Va en la otra quincena' : vacio;
  return hecho ? `${lleva} · ${falta.toLowerCase()}` : falta;
}

export function categorias({ estado, hoy, volver, pintar }) {
  const modo = modoDePeriodo();
  const { periodo } = elegirPeriodo(estado, modo, undefined, hoy);
  const ingresos = ingresosEsperados(estado, periodo, hoy);
  const gastos = gastosEsperados(estado, periodo, hoy);
  const todas = new Map(categoriasDe(estado.categorias).map((suya) => [suya.id, suya]));
  const aspecto = (id) => {
    const [icono, color] = iconoDeCategoria(todas.get(id));
    return { icono, color };
  };
  return [
    cabeceraHoja('Categorías', volver, { icono: 'caret-left', texto: 'Volver' }),
    selectorDePeriodo(pintar),
    h('div', { class: 'mes' }, tituloDePeriodo(modo, periodo)),
    subtitulo('Ingresos', h('span', null, `Esperas ${dinero(ingresos.tope)}`)),
    grupo(
      ingresos.tipos.map(({ id, nombre, entro, tope }) => renglon({
        ...aspecto(INGRESOS), titulo: nombre, detalle: avance('Entró', entro, tope, 'Sin monto'),
        valor: tope > 0 && dinero(tope), href: id && `#categoria/${INGRESOS}/${id}`,
      })),
      renglon({ icono: 'plus', color: 'menta', titulo: 'Agregar ingreso', href: `#categoria/${INGRESOS}/nuevo` })),
    subtitulo('Gastos', h('span', null, `Tope ${dinero(gastos.tope)}`)),
    grupo(
      gastos.categorias.map(({ id, gastado, tope }) => renglon({
        ...aspecto(id), titulo: todas.get(id).nombre, detalle: avance('Llevas', gastado, tope, 'Sin tope'),
        valor: tope > 0 && dinero(tope), href: `#categoria/${id}`,
      })),
      renglon({ icono: 'plus', color: 'menta', titulo: 'Agregar categoría', href: '#categoria/nueva' })),
    h('p', { class: 'nota' }, 'Lo que debes no entra aquí: el pago de la tarjeta, las cuotas de tasa cero y los préstamos van en Deudas.'),
  ];
}

export function categoria(ctx, id, tipoId) {
  const { estado, hoy, guardar, volver } = ctx;
  const previa = categoriasDe(estado.categorias).find((c) => c.id === id);
  const deIngresos = id === INGRESOS;
  const quincena = elegirPeriodo(estado, 'quincena', undefined, hoy).periodo;
  const mes = elegirPeriodo(estado, 'mes', undefined, hoy).periodo;
  const [icono, color] = iconoDeCategoria(previa);
  const filas = [];
  const lista = h('div', null);
  const general = editorDeTope(previa?.presupuesto, 'gasto', quincena);
  const todo = plegable({ titulo: 'Tope de toda la categoría', detalle: ' ' }, general.nodos);
  const total = h('p', { class: 'nota' });
  const deTodo = !deIngresos && campoDeComercios(comerciosDe(estado, id));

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
    const suyos = filas.map((fila) => fila.ver()).filter(Boolean);
    todo.querySelector('summary small').textContent = general.ver().texto;
    todo.parentNode.hidden = deIngresos || suyos.length > 0;
    total.hidden = !suyos.length;
    total.textContent = `Esta quincena, del ${rangoDe(quincena)}, suman ${dinero(suma(suyos, quincena))}. En todo el mes, ${dinero(suma(suyos, mes))}.`;
  };
  const agregar = (tipo) => {
    const fila = filaDeTipo(tipo, deIngresos, quincena, !deIngresos && campoDeComercios(tipo.id ? comerciosDe(estado, id, tipo.id) : ''), () => {
      filas.splice(filas.indexOf(fila), 1);
      fila.nodo.remove();
      ver();
    });
    filas.push(fila);
    lista.append(fila.nodo);
    if (tipoId && tipo.id === tipoId) fila.nodo.open = true;
    return fila;
  };
  (deIngresos ? tiposDeIngreso(estado) : previa?.subtipos ?? []).forEach(agregar);
  if (tipoId === 'nuevo') agregar({}).nodo.open = true;

  const form = formulario('Guardar', async (datos) => {
    const tipos = filas.map((fila) => fila.leer());
    const nueva = categoriaDesde(previa, {
      nombre: datos.nombre, icono: datos.icono, color: datos.color, tipos, ...(!todo.parentNode.hidden && general.leer()),
    });
    await guardar({ ...guardarCategoria(estado, nueva), ...(deTodo && guardarComercios(estado, nueva, [{ comercios: deTodo.leer() }, ...tipos])) });
    volver();
  },
  grupo(campo('Nombre', entrada('nombre', { value: previa?.nombre ?? '', placeholder: 'Mascotas' })), aspecto),
  subtitulo(deIngresos ? 'Tus ingresos' : 'Tipos y topes'),
  h('div', { class: 'grupo' }, lista, renglonDeAgregar(deIngresos ? 'Agregar ingreso' : 'Agregar tipo', () => {
    const fila = agregar({});
    fila.nodo.open = true;
    ver();
    fila.nodo.querySelector('input').focus();
  })),
  total, grupo(todo),
  deTodo && [subtitulo('Comercios sin tipo'), grupo(deTodo.nodo), h('p', { class: 'nota' }, 'Escribe parte del nombre como sale en el correo del banco. Lo que lo diga entra aquí sin preguntarte.')]);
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

const renglonDeAgregar = (texto, alTocar) => h('button', { type: 'button', class: 'renglon nuevo-renglon', onclick: alTocar },
  insignia('plus', 'menta'), h('span', { class: 'titulo' }, texto));

function editorDeTope(presupuesto, clase, { quincenas }) {
  const modo = selector('modo-tope', MODOS[clase], !presupuesto ? 'no' : presupuesto.dias ? 'dia' : presupuesto.alMes ? 'mes' : 'quincena');
  const precio = monto('monto-tope', { value: comoTexto(presupuesto?.monto), placeholder: '0' });
  const pago = selector('pago-tope', PAGOS, String(presupuesto?.alMes ?? 30));
  const dias = h('div', { class: 'fichas dias', role: 'group', 'aria-label': 'Días' }, DIAS.map(([valor, letra, dia]) => h('label', null,
    h('input', { type: 'checkbox', value: valor, checked: presupuesto?.dias?.includes(valor), 'aria-label': dia }), h('span', null, letra))));
  const cuanto = campo('Monto', precio);
  const cual = campo('Quincena', pago);
  const nota = h('p', { class: 'nota' });

  const leer = () => (modo.value === 'no' ? {} : {
    monto: precio.value,
    ...(modo.value === 'dia' && { dias: [...dias.querySelectorAll(':checked')].map(({ value }) => Number(value)) }),
    ...(modo.value === 'mes' && { alMes: Number(pago.value) }),
  });
  const ver = () => {
    cuanto.hidden = modo.value === 'no';
    cual.hidden = modo.value !== 'mes';
    dias.hidden = modo.value !== 'dia';
    nota.hidden = !['dia', 'mes'].includes(modo.value);
    cuanto.querySelector('.etiqueta').textContent = { dia: 'Cada día gasto', mes: 'Cada mes' }[modo.value] ?? 'Cada quincena';
    nota.textContent = modo.value === 'mes' ? 'Cuenta completo en esa quincena y una sola vez en el mes.' : 'Escribe cuánto gastas cada día y elige los días.';
    let valor = 0;
    try {
      valor = leerMonto(precio.value);
    } catch {
      valor = 0;
    }
    if (modo.value === 'no' || !(valor > 0)) return { texto: MODOS[clase][0][1] };
    const nuevo = { ...leer(), monto: valor };
    if (nuevo.alMes) return { nuevo, texto: `${dinero(valor)} al mes, ${nuevo.alMes === 15 ? 'en la del 15' : 'en la de fin de mes'}` };
    if (!nuevo.dias) return { nuevo, texto: `${dinero(valor)} por quincena` };
    const tope = topeDe(nuevo, quincenas);
    const cuenta = porDias({ dias: tope.dias, precio: valor }, dinero);
    if (tope.dias) nota.textContent = `Esta quincena trae ${cuenta} = ${dinero(tope.monto)}.`;
    return { nuevo, texto: `${cuenta} esta quincena` };
  };
  return { nodos: [grupo(campo(clase === 'gasto' ? 'Tope' : 'Esperas', modo), cuanto, cual), dias, nota], leer, ver };
}

function campoDeComercios(value) {
  const texto = h('textarea', { name: 'comercios', rows: 3, autocapitalize: 'words', value, placeholder: 'Separados por coma' });
  return { nodo: campo('Comercios que van aquí', texto, { alto: true }), leer: () => texto.value };
}

function filaDeTipo({ id, nombre = '', presupuesto }, deIngresos, quincena, comercios, alQuitar) {
  const texto = entrada('nombre-tipo', { value: nombre, placeholder: deIngresos ? 'Alquiler' : 'Uber' });
  const salario = deIngresos && id === SALARIO;
  const tope = !salario && editorDeTope(presupuesto, deIngresos ? 'ingreso' : 'gasto', quincena);
  const nodo = plegable({ titulo: nombre || 'Nuevo', detalle: ' ' },
    grupo(campo('Nombre', texto)),
    salario
      ? [h('p', { class: 'nota' }, 'Es la quincena que pusiste en Ajustes. El monto se cambia allá.'), enlace('Ir a Ajustes', '#ajustes')]
      : [tope.nodos, comercios && grupo(comercios.nodo), accion(deIngresos ? 'Quitar este ingreso' : 'Quitar este tipo', alQuitar, 'peligro')]);
  return {
    nodo,
    leer: () => ({ id, nombre: texto.value, ...(tope && tope.leer()), ...(comercios && { comercios: comercios.leer() }) }),
    ver() {
      const { nuevo, texto: detalle } = tope ? tope.ver() : { nuevo: presupuesto, texto: presupuesto ? `${dinero(presupuesto.monto)} por quincena` : 'Sin monto' };
      nodo.querySelector('summary .titulo').textContent = texto.value.trim() || 'Nuevo';
      nodo.querySelector('summary small').textContent = detalle;
      return nuevo;
    },
  };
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
  const destino = selector('destino', categoriasDe(estado.categorias).filter(({ id }) => ![previa.id, INGRESOS].includes(id)).map(({ id, nombre }) => [id, nombre]));
  return grupo(plegable({ titulo: 'Eliminar categoría', detalle: usos === 1 ? 'Se usa 1 vez' : `Se usa ${usos} veces` },
    h('p', { class: 'nota' }, 'Lo que tiene pasa a otra categoría. No se pierde ningún movimiento.'),
    grupo(campo('Pasarlo a', destino)),
    accion('Eliminar y pasar todo', () => borrar(destino.value), 'peligro')));
}
