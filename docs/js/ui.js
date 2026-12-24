import { formato } from './dinero.js';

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

export const dinero = (monto, moneda = 'CRC') => formato(monto, moneda);

export const campo = (etiqueta, control) => h('label', { class: 'campo' }, h('span', null, etiqueta), control);

export const entrada = (name, props) => h('input', { name, autocomplete: 'off', ...props });

export const monto = (name, props) => entrada(name, { inputmode: 'decimal', ...props });

export const comoTexto = (centimos) => (centimos === undefined ? '' : (centimos / 100).toFixed(2));

export const selector = (name, opciones, value, props) => h('select', { name, value: value ?? opciones[0]?.[0], ...props },
  opciones.map(([valor, texto]) => h('option', { value: valor }, texto)));

export const fichas = (name, opciones, elegido, props) => h('div', { class: 'fichas', ...props },
  opciones.map(([valor, texto]) => h('label', null,
    h('input', { type: 'radio', name, value: valor, checked: valor === elegido }), h('span', null, texto))));

export const fila = (texto, valor, clase) => h('div', { class: `fila ${clase ?? ''}` }, h('span', null, texto), h('strong', null, valor));

export const fecha = (texto) => new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  .format(new Date(`${texto.slice(0, 10)}T00:00Z`));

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
      } catch (error) {
        aviso.textContent = error.message;
      } finally {
        enviar.disabled = false;
      }
    },
  }, hijos, enviar, aviso);
}

export const accion = (texto, alTocar, clase = 'secundario') => h('button', {
  type: 'button',
  class: clase,
  onclick: async (evento) => {
    evento.target.disabled = true;
    try {
      await alTocar();
    } catch (error) {
      alert(error.message);
      evento.target.disabled = false;
    }
  },
}, texto);
