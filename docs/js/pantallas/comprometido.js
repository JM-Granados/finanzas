import { nombreDeDeuda } from '../analisis.js';
import { resumen } from '../motor.js';
import { cabeceraHoja, cifra, enLaOtra, enLasDos, fecha, grupo, h, renglon, subtitulo, total } from '../ui.js';
import { loQueViene } from './calendario.js';

const cuando = (vence, hoy, texto = 'Vence') => `${vence < hoy ? 'Venció' : texto} el ${fecha(vence)}`;

export function loDeTarjeta(estado, { cuentaId, compras, planes }) {
  const href = `#tarjeta/${cuentaId}`;
  return [
    compras > 0 && { icono: 'shopping-bag', color: 'rosa', titulo: 'Compras', otra: enLaOtra(compras, 'CRC') || undefined, valor: total(compras), href },
    ...planes.map(({ id, monto, tasa }) => ({
      icono: 'coins', color: 'amarillo', titulo: nombreDeDeuda(estado, id), detalle: 'Cuota a tasa cero', otra: enLaOtra(monto, 'CRC', tasa) || undefined, valor: total(monto), href,
    })),
  ].filter(Boolean);
}

export function otroPago(pago, hoy) {
  const { vence, montos, monto, tasa } = pago;
  const { icono, color, titulo, href } = loQueViene({ ...pago, fecha: vence }, hoy);
  return { icono, color, titulo, href, detalle: pago.clase === 'evento' ? `Es el ${fecha(vence)}` : cuando(vence, hoy), otra: (tasa ? enLaOtra(montos.CRC, 'CRC', tasa) : enLasDos(montos)) || undefined, valor: total(monto) };
}

export function comprometido({ estado, hoy, volver }) {
  const { separado, comprometido: suma, disponible, quincenas: [proxima] } = resumen(estado, hoy);
  const tarjetas = separado.filter(({ clase }) => clase === 'tarjeta');
  const pagos = separado.filter(({ clase }) => clase !== 'tarjeta');
  return [
    cabeceraHoja('Comprometido', volver, { icono: 'caret-left', texto: 'Volver' }),
    h('div', { class: 'gastado' }, h('small', null, 'Ya debes separar'), cifra(suma), h('small', null, `Si lo pagas hoy te ${disponible < 0 ? 'faltan' : 'quedan'} ${total(Math.abs(disponible))}`)),
    !separado.length && h('p', { class: 'nota' }, 'No tienes nada que pagar antes de tu próxima quincena.'),
    tarjetas.map((parte) => [
      subtitulo(parte.nombre, h('span', null, `${total(parte.monto)} · ${cuando(parte.vence, hoy, 'se paga').toLowerCase()}`)),
      grupo(loDeTarjeta(estado, parte).map(renglon)),
    ]),
    pagos.length > 0 && [subtitulo('Otros pagos', h('span', null, total(pagos.reduce((lleva, { monto }) => lleva + monto, 0)))), grupo(pagos.map((pago) => renglon(otroPago(pago, hoy))))],
    proxima?.comprometido > 0 && [subtitulo('Todavía no cuenta'), grupo(renglon({
      icono: 'calendar-blank', color: 'menta', titulo: `Se suma el ${fecha(proxima.fecha)}`, detalle: 'Cuotas y pagos que vas a cubrir con esa quincena', valor: total(proxima.comprometido), href: '#calendario',
    }))],
  ];
}
