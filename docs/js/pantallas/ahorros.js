import { actualizarSaldo, ahorroDe, ahorrosDe, aporteDesde } from '../ahorros.js';
import { cadaCuanto, saltar } from '../deudas.js';
import { cuentaDesde, leerMonto } from '../registro.js';
import { accion, cabeceraHoja, campo, comoTexto, dinero, enlace, entrada, fecha, formulario, grupo, h, monto, plegable, renglon, selector, subtitulo } from '../ui.js';
import { conBarra } from './comunes.js';
import { CADA, elegidoDeCada, filaDeApartado } from './deudas.js';
import { editor } from './movimientos.js';

const mesDe = (dia) => new Intl.DateTimeFormat('es-CR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${dia}T00:00Z`));

export function ahorros(ctx) {
  const { estado, volver } = ctx;
  const cuentas = ahorrosDe(estado);
  const apartados = estado.apartados.filter(({ estado: cual }) => cual === 'ahorro');
  return [
    cabeceraHoja('Ahorros', volver, { icono: 'caret-left', texto: 'Volver' }),
    h('p', { class: 'nota' }, 'Esta plata está aparte: no cuenta en tu disponible, y pasarla aquí no es un gasto.'),
    cuentas.map((cuenta) => seccionDe(ctx, cuenta)),
    apartados.length > 0 && [subtitulo('Apartado en tu banco'), grupo(apartados.map((apartado) => filaDeApartado(ctx, apartado)))],
    cuentas.length > 0 && subtitulo('Otro ahorro'),
    grupo(plegable({ icono: 'plus', color: 'menta', titulo: 'Agregar un ahorro', nuevo: true }, formAhorro(ctx))),
  ];
}

export function moverAhorro(ctx, id, saco) {
  const { cuentas } = ctx.estado;
  const ahorro = cuentas.find((cuenta) => cuenta.id === id);
  if (!ahorro) return ahorros(ctx);
  const { nombre, moneda } = ahorro;
  const debitos = cuentas.filter(({ clase }) => clase === 'debito');
  const banco = (debitos.find((cuenta) => cuenta.moneda === moneda) ?? debitos[0])?.id;
  return editor(ctx, saco
    ? { titulo: `Sacar de ${nombre}`, cuentaId: id, destinoId: banco, moneda }
    : { titulo: `Guardar en ${nombre}`, cuentaId: banco, destinoId: id, moneda });
}

function comoVa({ meta, moneda }, falta) {
  if (!meta) return 'Sin meta';
  return falta ? `Te faltan ${dinero(falta, moneda)} de ${dinero(meta.monto, moneda)}` : `Llegaste a tu meta de ${dinero(meta.monto, moneda)}`;
}

function aEsteRitmo({ meta }, { falta, llega }) {
  if (!falta) return undefined;
  const plazo = meta.fecha && `Tu meta es para ${mesDe(meta.fecha)}.`;
  const ritmo = llega && `A este ritmo llegas en ${mesDe(llega)}${meta.fecha ? (llega <= meta.fecha ? ', a tiempo' : ', después de tu fecha') : ''}.`;
  return [plazo, ritmo].filter(Boolean).join(' ');
}

function seccionDe(ctx, cuenta) {
  const { estado, hoy, momento, guardar } = ctx;
  const { id, nombre, moneda } = cuenta;
  const ahorro = ahorroDe(estado, cuenta, hoy);
  const { saldo, aporte, parte, falta } = ahorro;
  const ritmo = aEsteRitmo(cuenta, ahorro);
  const usada = estado.movimientos.some((m) => m.cuentaId === id || m.destinoId === id);
  const fila = renglon({ icono: 'piggy-bank', color: 'verde', titulo: 'Ahorrado', detalle: comoVa(cuenta, falta), valor: dinero(saldo, moneda) });
  return [
    subtitulo(nombre),
    grupo(
      parte === undefined ? fila : conBarra(fila, parte),
      aporte
        ? plegable({
          icono: 'calendar-blank', color: 'azul', titulo: 'Aporte automático', valor: dinero(aporte.monto, moneda), detalle: `${fecha(aporte.proximo)} · ${cadaCuanto(aporte)}`,
        },
        formAporte(ctx, cuenta, aporte),
        accion('Saltar el próximo', () => guardar({ fijos: [saltar(aporte).fijo] })),
        accion('Quitar aporte', () => guardar({ fijos: [{ ...aporte, borrado: true }] }), 'peligro'))
        : plegable({ icono: 'calendar-blank', color: 'azul', titulo: 'Agregar aporte automático', detalle: 'Si te lo rebajan en una fecha fija' }, formAporte(ctx, cuenta)),
      plegable({ icono: 'scales', color: 'gris', titulo: 'Actualizar saldo' },
        h('p', { class: 'nota' }, 'Escribe lo que dice hoy tu ahorro. La diferencia se anota como rendimientos, no como ingreso.'),
        formulario('Actualizar', (datos) => guardar(actualizarSaldo(estado, cuenta, leerMonto(datos.saldo), momento())), grupo(
          campo('Saldo de hoy', monto('saldo', { required: true, placeholder: '0' }))))),
      plegable({ icono: 'note-pencil', color: 'gris', titulo: 'Nombre y meta' },
        formAhorro(ctx, cuenta, aporte),
        !usada && accion('Eliminar ahorro', () => guardar({ cuentas: [{ ...cuenta, borrado: true }], fijos: aporte ? [{ ...aporte, borrado: true }] : [] }), 'peligro'))),
    ritmo && h('p', { class: 'nota' }, ritmo),
    h('div', { class: 'botones' }, enlace('Guardar más', `#ahorro/${id}`), enlace('Sacar', `#ahorro/${id}/saco`)),
  ];
}

const formAhorro = ({ hoy, momento, guardar }, cuenta, aporte) => formulario('Guardar', (datos) => {
  const nueva = cuentaDesde({ ...datos, clase: 'ahorro' }, cuenta, momento());
  return guardar({ cuentas: [nueva], fijos: aporte ? [{ ...aporte, nombre: nueva.nombre }] : [] });
}, grupo(
  campo('Nombre', entrada('nombre', { value: cuenta?.nombre ?? '', required: true, placeholder: 'Multimoney' })),
  !cuenta && campo('Saldo de hoy', monto('saldo', { required: true, placeholder: '0' })),
  !cuenta && campo('Moneda', selector('moneda', [['CRC', 'Colones'], ['USD', 'Dólares']])),
  campo('Meta', monto('meta', { value: comoTexto(cuenta?.meta?.monto), placeholder: 'Opcional' })),
  campo('Fecha de la meta', entrada('metaFecha', { type: 'date', value: cuenta?.meta?.fecha ?? '' }), { hoy })));

function formAporte({ estado, hoy, guardar }, cuenta, aporte) {
  const debitos = estado.cuentas.filter(({ clase, moneda }) => clase === 'debito' && moneda === cuenta.moneda);
  if (!debitos.length) return h('p', { class: 'nota' }, `Hace falta una cuenta de débito en ${cuenta.moneda === 'CRC' ? 'colones' : 'dólares'}. Agrégala en Ajustes.`);
  return [
    h('p', { class: 'nota' }, 'En esa fecha lo anoto solo, sin preguntarte. Si un día no te lo rebajan, bórralo en Movimientos.'),
    formulario('Guardar', (datos) => guardar({ fijos: [aporteDesde(datos, cuenta, aporte, hoy)] }), grupo(
      campo('Monto', monto('monto', { value: comoTexto(aporte?.monto), required: true, placeholder: '0' })),
      campo('Sale de', selector('cuentaId', debitos.map((c) => [c.id, c.nombre]), aporte?.cuentaId)),
      campo('Próximo', entrada('proximo', { type: 'date', value: aporte?.proximo ?? '' }), { hoy }),
      campo('Se repite', selector('cadaMeses', CADA, elegidoDeCada(aporte) ?? 'quincena')))),
  ];
}
