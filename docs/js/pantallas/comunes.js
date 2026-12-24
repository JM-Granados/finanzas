import { quincenasPendientes } from '../cuadre.js';
import { aCRC } from '../dinero.js';
import { entra } from '../movimientos.js';
import { categoriasDe, quincenaConfirmada } from '../registro.js';
import { esSinpe } from '../revision.js';
import { accion, dinero, fecha, fichas, grupo, h, renglon, rueda } from '../ui.js';

const SIN_ICONO = ['tag', 'gris'];
const POR_CATEGORIA = {
  transporte: ['car', 'azul'],
  comida: ['fork-knife', 'naranja'],
  casa: ['house', 'verde'],
  compras: ['shopping-bag', 'rosa'],
  salud: ['heartbeat', 'rojo'],
  entretenimiento: ['film-slate', 'morado'],
  finanzas: ['coins', 'amarillo'],
  ingresos: ['arrow-down-left', 'menta'],
};
const POR_TIPO = {
  gasto: ['Gasto', ...SIN_ICONO],
  ingreso: ['Ingreso', 'arrow-down-left', 'menta'],
  traslado: ['Traslado', 'arrows-left-right', 'azul'],
  de_paso_entrada: ['De paso', 'users', 'gris'],
  de_paso_salida: ['De paso', 'users', 'gris'],
  presto: ['Presté', 'users', 'amarillo'],
  me_prestan: ['Me prestaron', 'users', 'amarillo'],
  abono_mio: ['Pagué un préstamo', 'users', 'amarillo'],
  abono_recibido: ['Me pagaron un préstamo', 'users', 'amarillo'],
  ajuste_mas: ['Ajuste', 'scales', 'gris'],
  ajuste_menos: ['Ajuste', 'scales', 'gris'],
};

export const iconoDeCategoria = (id) => POR_CATEGORIA[id] ?? SIN_ICONO;

export const nombreDeTipo = (tipo) => POR_TIPO[tipo]?.[0] ?? tipo;

export const signo = (m) => (entra(m) ? '+' : '');

const nombreDe = (m) => (esSinpe(m) && { gasto: 'SINPE enviado', ingreso: 'SINPE recibido' }[m.tipo]) || nombreDeTipo(m.tipo);

export function eleccionDeCategoria({ categorias }, { categoriaId, subtipoId }) {
  const todas = categoriasDe(categorias);
  const subtipos = h('div', null);
  const pintar = (id, elegido) => {
    const opciones = todas.find((c) => c.id === id)?.subtipos.map((s) => [s.id, s.nombre]) ?? [];
    subtipos.replaceChildren(...(opciones.length ? [fichas('subtipoId', opciones, elegido)] : []));
  };
  pintar(categoriaId, subtipoId);
  return h('div', {
    onchange: ({ target }) => { if (target.name === 'categoriaId') pintar(target.value); },
  }, rueda('categoriaId', todas.map((c) => [c.id, c.nombre, ...iconoDeCategoria(c.id)]), categoriaId), subtipos);
}

export function rotulo({ cuentas, categorias }, m) {
  const cuenta = cuentas.find(({ id }) => id === m.cuentaId);
  const destino = m.tipo === 'traslado' && cuentas.find(({ id }) => id === m.destinoId);
  const categoria = categoriasDe(categorias).find(({ id }) => id === m.categoriaId);
  const subtipo = categoria?.subtipos.find(({ id }) => id === m.subtipoId);
  const tipo = destino ? `${destino.clase === 'credito' ? 'Pago de' : 'Traslado a'} ${destino.nombre}` : nombreDe(m);
  const [titulo, ...resto] = new Set([m.comercio, m.descripcion, subtipo?.nombre, categoria?.nombre ?? tipo].filter(Boolean));
  const [icono, color] = categoria ? iconoDeCategoria(categoria.id) : POR_TIPO[m.tipo]?.slice(1) ?? SIN_ICONO;
  const detalle = [...resto.reverse(), cuenta?.nombre, m.estado === 'por_revisar' && 'por revisar', m.estado === 'ignorado' && 'ignorado'];
  return { titulo, detalle: detalle.filter(Boolean).join(' · '), icono, color };
}

export function gastoDelDia({ cuentas, config }, movimientos) {
  let total = 0;
  for (const m of movimientos) {
    if (m.tipo !== 'gasto' || m.estado === 'ignorado') continue;
    const moneda = m.montoCuenta ? cuentas.find(({ id }) => id === m.cuentaId).moneda : m.moneda;
    if (moneda !== 'CRC' && !config.tasaRef) return null;
    total += aCRC(m.montoCuenta || m.monto, moneda, config.tasaRef);
  }
  return total;
}

export const filaDeMovimiento = (estado, m) => renglon({
  ...rotulo(estado, m),
  href: `#editar/${m.id}`,
  valor: `${signo(m)}${dinero(m.monto, m.moneda)}`,
  clase: entra(m) ? 'entra' : '',
});

export const avisosDeQuincena = ({ estado, hoy, momento, guardar }) => quincenasPendientes(estado, hoy).map((dia) => grupo(
  renglon({
    icono: 'calendar-blank', color: 'menta', titulo: '¿Ya entró tu quincena?', detalle: `La del ${fecha(dia)}`,
    valor: dinero(estado.config.quincena.monto, estado.config.quincena.moneda),
  }),
  accion('Sí, ya entró', () => guardar({ movimientos: [quincenaConfirmada(estado, dia, momento())] }), 'principal')));
