import { usarApartado } from '../deudas.js';
import { aCRC } from '../dinero.js';
import { eventosDe, fechaConocida, fechasSugeridas, noGastaEn } from '../eventos.js';
import { sumarDias } from '../fechas.js';
import { eventoDesde } from '../registro.js';
import { accion, cabeceraHoja, campo, comoTexto, elDia, enAmbas, enlace, entrada, fecha, formulario, grupo, h, MONEDAS, monto, renglon, selector, subtitulo, total } from '../ui.js';
import { conBarra, filaDeMovimiento } from './comunes.js';

const DIAS_A_LA_VISTA = 30;
const ASPECTO = { icono: 'gift', color: 'morado' };

export function comoVaLaFecha({ id, nombre, fecha: dia, monto: presupuesto, moneda, gastado }, hoy, tasa) {
  const tope = aCRC(presupuesto, moneda, tasa);
  const paso = dia < hoy;
  const pasado = gastado > tope;
  const lleva = pasado ? `te pasaste por ${total(gastado - tope)}` : gastado ? `${paso ? 'gastaste' : 'llevas'} ${total(gastado)}` : paso ? 'no gastaste nada' : 'todavía nada';
  return {
    ...ASPECTO, titulo: nombre, href: `#fecha/${id}`, detalle: `${paso ? `Fue el ${fecha(dia)}` : fecha(dia)} · ${lleva}`, ...enAmbas(presupuesto, moneda),
    parte: gastado / tope, color: pasado ? 'rojo' : 'menta', clase: pasado ? 'mal' : '',
  };
}

function filaDeFecha({ estado, hoy }, evento) {
  const { parte, color, ...datos } = comoVaLaFecha(evento, hoy, estado.config.tasaRef);
  return conBarra(renglon({ ...datos, ...ASPECTO }), parte, color);
}

export const listaDeFechas = (ctx) => [
  subtitulo('Fechas importantes'),
  grupo(
    eventosDe(ctx.estado, ctx.hoy).filter(({ fecha: dia }) => dia >= sumarDias(ctx.hoy, -DIAS_A_LA_VISTA)).map((evento) => filaDeFecha(ctx, evento)),
    renglon({ icono: 'plus', color: 'menta', titulo: 'Agregar una fecha', detalle: 'Un cumpleaños, un viaje, una fiesta', href: '#fecha/nueva' })),
];

export function avisoDeFecha({ estado, hoy, guardar }) {
  const [sugerida] = fechasSugeridas(estado, hoy);
  return sugerida && grupo(
    renglon({ ...ASPECTO, titulo: `Se viene ${sugerida.nombre}`, detalle: `${fecha(sugerida.fecha)} · ¿vas a gastar algo?` }),
    enlace('Sí, ponerle presupuesto', `#fecha/${sugerida.id}`, 'principal'),
    accion('No voy a gastar', () => guardar({ apartados: [noGastaEn(sugerida)] })));
}

export function fechaImportante(ctx, id) {
  const { estado, hoy, guardar, volver } = ctx;
  const evento = eventosDe(estado, hoy).find((suyo) => suyo.id === id);
  const guardado = estado.apartados.find((suyo) => suyo.id === id);
  const previo = evento ? guardado : fechaConocida(id);
  const compras = evento ? estado.movimientos.filter(({ apartadoId, estado: cual }) => apartadoId === id && cual !== 'ignorado').sort((a, b) => b.fecha.localeCompare(a.fecha)) : [];
  return [
    cabeceraHoja(previo?.nombre ?? 'Nueva fecha', volver, { icono: 'x', texto: 'Cancelar' }),
    h('p', { class: 'nota' }, 'Lo separo de la quincena que la cubre. Lo que no gastes vuelve a tu disponible al día siguiente.'),
    formulario('Guardar', async (datos) => {
      await guardar({ apartados: [eventoDesde(datos, previo, hoy)] });
      volver();
    }, grupo(
      campo('Nombre', entrada('nombre', { value: previo?.nombre ?? '', required: true, placeholder: 'Cumpleaños de Ana' })),
      campo('Presupuesto', monto('monto', { value: comoTexto(previo?.monto), required: true, placeholder: '0' })),
      campo('Moneda', selector('moneda', MONEDAS, previo?.moneda)),
      campo('Fecha', entrada('fecha', { type: 'date', value: previo?.fecha ?? '' }), { hoy }))),
    evento && [
      subtitulo('Lo que llevas', h('span', null, total(evento.gastado))),
      compras.length > 0 && grupo(compras.map((m) => filaDeMovimiento(estado, m))),
      h('p', { class: 'nota' }, `Para sumar una compra aquí, ábrela en Movimientos y en “Es para” elige ${evento.nombre}.`),
      accion('Eliminar', async () => {
        if (!confirm(`¿Eliminar ${evento.nombre}? Tus compras no se borran.`)) return;
        await guardar({ apartados: [usarApartado(guardado, 'liberar')] });
        volver();
      }, 'peligro'),
    ],
  ];
}

export const cuandoEs = ({ fecha: dia, falta, gastado }, hoy) => [
  dia < hoy ? `Fue ${elDia(dia, hoy)}` : `Es ${dia === hoy ? 'hoy' : `el ${fecha(dia)}`}`, gastado > 0 && `llevas ${total(gastado)}`, gastado > 0 && falta > 0 && `quedan ${total(falta)}`,
].filter(Boolean).join(' · ');
