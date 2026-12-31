import { calendario as todoLoQueViene } from '../calendario.js';
import { cabeceraHoja, cifra, elDia, enLaOtra, fecha, grupo, h, renglon, subtitulo, sumaEnAmbas, total, ver } from '../ui.js';
import { nombreDePeriodo } from './comunes.js';
import { listaDeFechas } from './eventos.js';

const CLASES = {
  quincena: { icono: 'arrow-down-left', color: 'menta', titulo: 'Quincena' },
  tarjeta: { icono: 'credit-card', color: 'azul', antes: 'Pago de ' },
  cuota: { icono: 'bank', color: 'naranja', antes: 'Cuota de ', href: '#deudas' },
  fijo: { icono: 'calendar-blank', color: 'azul', antes: '', href: '#deudas' },
  aporte: { icono: 'piggy-bank', color: 'verde', antes: 'Traspaso a ', href: '#ahorros' },
  evento: { icono: 'gift', color: 'morado', antes: '' },
  objetivo: { icono: 'piggy-bank', color: 'amarillo', antes: 'Vence tu objetivo ', href: '#ahorros' },
};

const cuando = (dia, hoy) => (dia < hoy ? `Venció ${elDia(dia, hoy)}` : dia === hoy ? 'Hoy' : fecha(dia));

export function loQueViene({ fecha: dia, clase: cual, nombre, id, cuentaId, montos: suyos, monto, queda, tasa }, hoy) {
  const { antes, ...datos } = CLASES[cual];
  const importe = tasa ? { valor: ver(suyos.CRC, 'CRC', tasa), otra: enLaOtra(suyos.CRC, 'CRC', tasa) } : suyos && sumaEnAmbas(suyos);
  const quedaria = queda < 0 ? `faltan ${total(-queda)}` : `quedan ${total(queda ?? 0)}`;
  return {
    ...datos, ...(cual === 'tarjeta' && { href: `#tarjeta/${cuentaId}` }), ...(cual === 'evento' && { href: `#fecha/${id}` }), titulo: datos.titulo ?? `${antes}${nombre}`,
    detalle: `${cuando(dia, hoy)} · ${queda === undefined ? 'pásalo a tu cuenta' : quedaria}`,
    ...(importe && { valor: `${monto > 0 ? '+' : ''}${importe.valor}`, otra: importe.otra }), clase: monto > 0 ? 'entra' : queda < 0 ? 'mal' : '',
  };
}

export function masBajoEn({ fecha: dia, clase, nombre }, hoy) {
  if (!clase) return 'Es lo que tienes hoy';
  return `${dia <= hoy ? 'Hoy' : `El ${fecha(dia)}`}, después ${{ aporte: 'del traspaso a', evento: 'de' }[clase] ?? 'de pagar'} ${nombre}`;
}

export function calendario(ctx) {
  const { estado, hoy, volver } = ctx;
  const { proximos, quincenas, masBajo } = todoLoQueViene(estado, hoy);
  const meses = Map.groupBy(proximos, ({ fecha: dia }) => (dia < hoy ? 'Ya venció' : nombreDePeriodo('mes', { hasta: dia })));
  return [
    cabeceraHoja('Lo que viene', volver, { icono: 'caret-left', texto: 'Volver' }),
    h('div', { class: 'gastado' },
      h('small', null, 'Lo menos que vas a tener'), cifra(masBajo.queda), h('small', null, masBajoEn(masBajo, hoy))),
    h('p', { class: 'nota' }, `Es lo mismo que “${masBajo.queda < 0 ? 'Te faltan' : 'Puedes gastar'}” en Inicio. No cuenta lo que gastes de aquí en adelante.`),
    !proximos.length && h('p', { class: 'nota' }, 'Aquí salen tus quincenas, pagos de tarjeta, cuotas, pagos fijos y fechas importantes.'),
    [...meses].map(([mes, suyos]) => [subtitulo(mes), grupo(suyos.map((cada) => renglon(loQueViene(cada, hoy))))]),
    listaDeFechas(ctx),
    quincenas.length > 0 && [
      subtitulo('Próximas quincenas'),
      grupo(quincenas.map((q) => renglon({
        icono: 'calendar-blank', color: 'menta', titulo: fecha(q.fecha), valor: total(q.queda), clase: q.queda < 0 ? 'mal' : '',
        detalle: `Entra ${total(q.entra)} · sale ${total(q.comprometido)}`,
      }))),
      h('p', { class: 'nota' }, 'Aquí el número es lo que te sobra después de separar lo que debes hoy en la tarjeta y lo que vence antes de la quincena siguiente.'),
    ],
  ];
}
