import { convertir, formato } from './dinero.js';
import { sumarDias } from './fechas.js';
import { icono } from './iconos.js';
import { leerMonto } from './registro.js';

export function h(etiqueta, props, ...hijos) {
  const nodo = document.createElement(etiqueta);
  const { value, ...resto } = props ?? {};
  for (const [nombre, valor] of Object.entries(resto)) {
    if (nombre.startsWith('on')) nodo.addEventListener(nombre.slice(2), valor);
    else if (valor !== false && valor !== undefined && valor !== null) nodo.setAttribute(nombre, valor === true ? '' : valor);
  }
  nodo.append(...hijos.flat(Infinity).filter((hijo) => hijo !== false && hijo !== undefined && hijo !== null));
  if (value !== undefined && value !== null) nodo.value = value;
  return nodo;
}

export const dinero = (monto, moneda = 'CRC') => formato(monto, moneda).replace(/,00$/, '').replace('-', '−');

export const MONEDAS = [['CRC', 'Colones'], ['USD', 'Dólares']];
export const SIMBOLOS = [['CRC', '₡'], ['USD', '$']];

let elegida = 'CRC';
let cambio;

export function verTotalesEn(moneda, tasa) {
  elegida = moneda === 'USD' && tasa > 0 ? 'USD' : 'CRC';
  cambio = tasa;
}

export const monedaElegida = () => elegida;

export const enLaElegida = (colones) => convertir(colones, 'CRC', elegida, cambio);

export const total = (colones) => dinero(enLaElegida(colones), elegida);

export const ver = (monto, moneda, tasa = cambio) => (moneda === elegida || !(tasa > 0) ? dinero(monto, moneda) : dinero(convertir(monto, moneda, elegida, tasa), elegida));

export function enLaOtra(monto, moneda, tasa) {
  const otra = elegida === 'CRC' ? 'USD' : 'CRC';
  if (tasa > 0) return dinero(convertir(monto, moneda, otra, tasa), otra);
  return moneda !== elegida && cambio > 0 && dinero(monto, moneda);
}

export const enAmbas = (monto, moneda, tasa) => ({ valor: ver(monto, moneda, tasa), otra: enLaOtra(monto, moneda, tasa) });

export const montos = (valores) => MONEDAS.filter(([moneda]) => valores[moneda]).map(([moneda]) => dinero(valores[moneda], moneda)).join(' + ') || dinero(0);

const enOtraMoneda = (valores) => MONEDAS.some(([moneda]) => moneda !== elegida && valores[moneda]);

export const verMontos = (valores) => (enOtraMoneda(valores) && !(cambio > 0) ? montos(valores)
  : dinero(MONEDAS.reduce((suma, [moneda]) => suma + (valores[moneda] ? convertir(valores[moneda], moneda, elegida, cambio) : 0), 0), elegida));

export const enLasDos = (valores) => enOtraMoneda(valores) && cambio > 0 && montos(valores);

export const sumaEnAmbas = (valores) => ({ valor: verMontos(valores), otra: enLasDos(valores) });

export const comoTexto = (centimos) => (centimos === undefined ? '' : dinero(centimos).slice(1));

export function cifra(colones, mal = colones < 0) {
  const monto = enLaElegida(colones);
  const [, signo, simbolo, enteros, centimos] = /^(-?)(\D)([\d.]+)(,\d+)$/.exec(formato(monto, elegida));
  return h('p', { class: `cifra ${enteros.length > 7 ? 'larga' : ''} ${mal ? 'mal' : ''}` },
    signo && '−', h('small', null, simbolo), enteros, h('small', { class: 'centimos' }, centimos));
}

export const fecha = (texto) => new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  .format(new Date(`${texto.slice(0, 10)}T00:00Z`));

export const mesDe = (dia) => new Intl.DateTimeFormat('es-CR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${dia}T00:00Z`));

export const momentoLocal = (iso) => new Intl.DateTimeFormat('es-CR', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Costa_Rica',
}).format(new Date(iso));

export const conAnio = (dia, hoy) => (dia.slice(0, 4) === hoy.slice(0, 4) ? diaCercano(dia, hoy) : `${fecha(dia)} ${dia.slice(0, 4)}`);

export const diaCercano = (dia, hoy) => ({ [hoy]: 'Hoy', [sumarDias(hoy, -1)]: 'Ayer' })[dia] ?? fecha(dia);

export const elDia = (dia, hoy) => (dia === hoy || dia === sumarDias(hoy, -1) ? diaCercano(dia, hoy).toLowerCase() : `el ${conAnio(dia, hoy)}`);

export const insignia = (nombre, color = 'gris') => h('span', { class: `insignia ${color}` }, icono(nombre));

const contenidoDe = ({ icono: nombre, color, titulo, detalle, otra, valor, clase = '' }) => [
  nombre && insignia(nombre, color),
  h('span', { class: 'texto' }, h('span', { class: 'titulo' }, titulo), (otra || detalle) && h('small', null, [otra, detalle].filter(Boolean).join(' · '))),
  valor && h('strong', { class: clase }, valor),
];

export const renglon = (datos) => h(datos.href ? 'a' : 'div', { class: 'renglon', href: datos.href }, contenidoDe(datos));

export const plegable = (datos, ...hijos) => h('details', null,
  h('summary', { class: `renglon ${datos.nuevo ? 'nuevo-renglon' : ''}` }, contenidoDe(datos), h('span', { class: 'flecha' }, icono('caret-right'))),
  h('div', { class: 'dentro' }, hijos));

export const ficha = (nombre, color, texto, valor, clase = '', href = undefined) => h(href ? 'a' : 'div', { class: 'tarjeta', href },
  insignia(nombre, color), href && h('span', { class: 'flecha' }, icono('caret-right')), h('small', null, texto), h('strong', { class: clase }, valor));

export const enlace = (texto, href, clase = 'secundario') => h('a', { class: `boton ${clase}`, href }, texto);

export const interruptor = (etiqueta, name, checked, { icono: nombre, color } = {}) => h('label', { class: 'renglon campo' },
  nombre && insignia(nombre, color), h('span', { class: 'etiqueta' }, etiqueta), h('input', { type: 'checkbox', switch: true, name, checked }));

export const grupo = (...hijos) => h('div', { class: 'grupo' }, hijos);

export const subtitulo = (texto, extra) => h('h2', null, texto, extra);

export const cabecera = (titulo, extra) => h('header', null, h('h1', null, titulo), extra,
  h('a', { class: 'redondo', href: '#ajustes', 'aria-label': 'Ajustes' }, icono('gear-six')));

export const cabeceraHoja = (titulo, volver, { icono: nombre, texto }) => h('header', { class: 'hoja' },
  h('button', { type: 'button', class: 'redondo', 'aria-label': texto, onclick: volver }, icono(nombre)), h('h1', null, titulo));

export const entrada = (name, props) => h('input', { name, autocomplete: 'off', ...props });

export const monto = (name, props) => entrada(name, {
  inputmode: 'decimal',
  onchange: ({ target }) => {
    try {
      target.value = comoTexto(leerMonto(target.value));
    } catch {
      return;
    }
  },
  ...props,
});

export const selector = (name, opciones, value, props) => h('select', { name, value: value ?? opciones[0]?.[0], ...props },
  opciones.map(([valor, texto]) => h('option', { value: valor }, texto)));

const visible = (control, hoy) => (control.tagName === 'SELECT'
  ? control.selectedOptions[0]?.textContent ?? 'Ninguna'
  : control.value && [conAnio(control.value.slice(0, 10), hoy), control.value.slice(11, 16)].filter(Boolean).join(', '));

export function campo(etiqueta, control, { icono: nombre, color, alto, hoy } = {}) {
  const cubierto = control.matches('select, [type=datetime-local], [type=date]');
  const valor = cubierto && h('span', { class: 'valor', 'aria-hidden': 'true' }, visible(control, hoy));
  if (cubierto) control.addEventListener('change', () => { valor.textContent = visible(control, hoy); });
  return h('label', { class: `renglon campo ${cubierto ? 'cubierto' : ''} ${alto ? 'alto' : ''}` },
    nombre && insignia(nombre, color), h('span', { class: 'etiqueta' }, etiqueta), valor,
    cubierto && h('span', { class: 'flecha' }, icono('caret-up-down')), control);
}

const opciones = (clase, name, lista, elegido, contenido) => h('div', { class: clase, role: 'radiogroup' }, lista.map((opcion) => h('label', null,
  h('input', { type: 'radio', name, value: opcion[0], checked: opcion[0] === elegido }), h('span', null, contenido(opcion)))));

export const segmentos = (name, lista, elegido, clase = '') => opciones(`segmentos ${clase}`, name, lista, elegido, ([, texto]) => texto);

export const fichas = (name, lista, elegido) => opciones('fichas', name, lista, elegido, ([, texto]) => texto);

export const rueda = (name, lista, elegido) => opciones('rueda', name, lista, elegido,
  ([, texto, nombre, color]) => [insignia(nombre, color), texto]);

export const muestrario = (name, lista, elegido, contenido) => h('div', { class: `muestrario ${name}`, role: 'radiogroup' }, lista.map((opcion) => h('label', null,
  h('input', { type: 'radio', name, value: opcion[0], checked: opcion[0] === elegido, 'aria-label': opcion[1] }), contenido(opcion))));

export function formulario(boton, alEnviar, ...hijos) {
  const aviso = h('p', { class: 'aviso', role: 'status' });
  const enviar = h('button', { type: 'submit' }, boton);
  return h('form', {
    onsubmit: async (evento) => {
      evento.preventDefault();
      enviar.disabled = true;
      aviso.textContent = '';
      try {
        const texto = await alEnviar(Object.fromEntries(new FormData(evento.target)));
        if (texto) aviso.textContent = texto;
        aviso.classList.toggle('bien', Boolean(texto));
      } catch (error) {
        aviso.textContent = error.message;
        aviso.classList.remove('bien');
      } finally {
        enviar.disabled = false;
      }
    },
  }, hijos, enviar, aviso);
}

export const accion = (texto, alTocar, clase = 'secundario') => h('button', {
  type: 'button',
  class: clase,
  onclick: async ({ currentTarget: boton }) => {
    boton.disabled = true;
    try {
      await alTocar();
    } catch (error) {
      alert(error.message);
    } finally {
      boton.disabled = false;
    }
  },
}, texto);
