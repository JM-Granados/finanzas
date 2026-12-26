import { categoriasDe, reglasDe } from '../registro.js';
import { borrarRegla, guardarRegla, tipoDeRegla } from '../revision.js';
import { accion, cabeceraHoja, fichas, formulario, grupo, h, renglon, subtitulo } from '../ui.js';
import { eleccionDeCategoria, eleccionDeCuenta, iconoDeCategoria, nombreDeTipo } from './comunes.js';
import { SALE } from './revisar.js';

const PARA = { reglasCategoria: ['Por comercio', 'Las compras de este comercio van en:'], palabras: ['Por lo que dice el SINPE', 'Los SINPE que digan esto son:'] };

function aspecto({ categorias, cuentas }, regla) {
  if (regla.accion === 'ahorro') {
    return { icono: 'arrows-left-right', color: 'azul', detalle: `Traspaso a ${cuentas.find(({ id }) => id === regla.destinoId)?.nombre ?? 'una cuenta que ya no está'}` };
  }
  const categoria = categoriasDe(categorias).find(({ id }) => id === regla.categoriaId);
  const [icono, color] = regla.categoriaId ? iconoDeCategoria(categoria) : ['users', 'gris'];
  const nombres = [categoria?.nombre, categoria?.subtipos.find(({ id }) => id === regla.subtipoId)?.nombre];
  return { icono, color, detalle: nombres.filter(Boolean).join(' · ') || nombreDeTipo(tipoDeRegla(regla)) };
}

export function reglas({ estado, volver }) {
  const tablas = reglasDe(estado).filter(([, lista]) => lista.length);
  return [
    cabeceraHoja('Reglas', volver, { icono: 'caret-left', texto: 'Volver' }),
    h('p', { class: 'nota' }, tablas.length
      ? 'Así clasifico tus correos. Si un comercio calza con dos reglas, gana la más larga. Un cambio vale para los próximos correos; lo ya anotado se queda como está.'
      : 'Todavía no hay reglas. Se crean cuando activas “Siempre igual” al revisar un movimiento, o al escribir comercios en una categoría.'),
    tablas.map(([tabla, lista]) => [
      subtitulo(PARA[tabla][0]),
      grupo(lista.toSorted(([a], [b]) => a.localeCompare(b, 'es')).map(([nombre, regla]) => renglon({
        ...aspecto(estado, regla), titulo: nombre, href: `#regla/${tabla}/${encodeURIComponent(nombre)}`,
      }))),
    ]),
  ];
}

export function regla({ estado, guardar, volver }, tabla, codificado) {
  const nombre = decodeURIComponent(codificado);
  const actual = estado.config[tabla]?.[nombre];
  const cabeza = cabeceraHoja('Cambiar regla', volver, { icono: 'x', texto: 'Cancelar' });
  if (!actual) return [cabeza, h('p', { class: 'nota' }, 'Esta regla ya no existe.')];
  const categoria = eleccionDeCategoria(estado, actual);
  const ahorro = h('div', null, eleccionDeCuenta(estado, {}, actual.destinoId), h('p', { class: 'nota' }, 'Solo vale para los SINPE en la moneda de esa cuenta.'));
  const form = formulario('Guardar', async (datos) => {
    await guardar(guardarRegla(estado, tabla, nombre, datos));
    volver();
  },
  tabla === 'palabras' && fichas('tipo', SALE, tipoDeRegla(actual)),
  ahorro,
  categoria.nodo);
  const ajustar = () => {
    const tipo = new FormData(form).get('tipo') ?? 'gasto';
    ahorro.hidden = tipo !== 'ahorro';
    categoria.ajustar({ tipo });
  };
  form.addEventListener('change', ajustar);
  ajustar();
  form.classList.add('pregunta');
  return [
    cabeza,
    grupo(renglon({ ...aspecto(estado, actual), titulo: nombre, detalle: PARA[tabla][1] })),
    form,
    accion('Borrar regla', async () => {
      await guardar(borrarRegla(estado, tabla, nombre));
      volver();
    }, 'peligro'),
  ];
}
