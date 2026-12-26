import { actualizarSaldo, ahorroDe, ahorrosDe, aporteDesde, debitosPara, historialDe, terminadosDe } from '../ahorros.js';
import { cadaCuanto, saltar, siguePagandose } from '../deudas.js';
import { alVencer } from '../objetivos.js';
import { cuentaDesde, leerMonto, porQueNoCierra } from '../registro.js';
import { accion, cabeceraHoja, campo, comoTexto, dinero, elDia, enlace, entrada, fecha, formulario, grupo, h, mesDe, MONEDAS, monto, plegable, renglon, selector, subtitulo } from '../ui.js';
import { conBarra } from './comunes.js';
import { CADA, elegidoDeCada, filaDeApartado } from './deudas.js';
import { editor } from './movimientos.js';
import { alVencerlo, CADA_CUOTA, sacarDeObjetivo, terminado } from './objetivos.js';

export function ahorros(ctx) {
  const { estado, volver } = ctx;
  const cuentas = ahorrosDe(estado);
  const apartados = estado.apartados.filter(({ estado: cual }) => cual === 'ahorro');
  const terminados = terminadosDe(estado);
  return [
    cabeceraHoja('Ahorros', volver, { icono: 'caret-left', texto: 'Volver' }),
    h('p', { class: 'nota' }, 'Esta plata está aparte: no cuenta en tu disponible, y pasarla aquí no es un gasto.'),
    cuentas.map((cuenta) => seccionDe(ctx, cuenta)),
    apartados.length > 0 && [subtitulo('Apartado en tu banco'), grupo(apartados.map((apartado) => filaDeApartado(ctx, apartado)))],
    cuentas.length > 0 && subtitulo('Otro ahorro'),
    grupo(
      plegable({ icono: 'plus', color: 'menta', titulo: 'Agregar un ahorro', detalle: 'Multimoney u otra cuenta aparte', nuevo: true }, formAhorro(ctx)),
      renglon({ icono: 'plus', color: 'menta', titulo: 'Nuevo objetivo del BAC', detalle: 'Con cuota automática y fecha en que vence', href: '#objetivo' })),
    terminados.length > 0 && [subtitulo('Terminados'), grupo(terminados.map((cuenta) => terminado(ctx, cuenta)))],
  ];
}

export function moverAhorro(ctx, id, saco) {
  const { cuentas } = ctx.estado;
  const ahorro = cuentas.find((cuenta) => cuenta.id === id);
  if (!ahorro) return ahorros(ctx);
  const { nombre, moneda, vence } = ahorro;
  if (saco && vence > ctx.hoy) return sacarDeObjetivo(ctx, ahorro);
  const banco = debitosPara(ctx.estado, moneda)[0]?.id;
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
  const { id, nombre, moneda, vence, tasaAnual } = cuenta;
  const ahorro = ahorroDe(estado, cuenta, hoy);
  const { saldo, aporte, parte, falta, alMes } = ahorro;
  const { ganado } = historialDe(estado, cuenta, hoy);
  const vencio = vence <= hoy;
  const ritmo = vence ? !vencio && `Cuando venza tendrás ${dinero(alVencer(estado, cuenta, hoy), moneda)}, sin contar el interés.` : aEsteRitmo(cuenta, ahorro);
  const nombreDelAporte = vence ? 'Cuota' : 'Aporte automático';
  const usada = estado.movimientos.some((m) => m.cuentaId === id || m.destinoId === id);
  const fila = renglon({ icono: 'piggy-bank', color: 'verde', titulo: 'Ahorrado', detalle: vence ? `${vencio ? 'Venció' : 'Vence'} ${elDia(vence, hoy)}` : comoVa(cuenta, falta), valor: dinero(saldo, moneda) });
  return [
    subtitulo(nombre),
    grupo(
      parte === undefined ? fila : conBarra(fila, parte),
      alMes > 0 && renglon({ icono: 'coins', color: 'amarillo', titulo: 'Genera cada mes', detalle: `Estimado, al ${conComa(tasaAnual)}\u00a0% anual`, valor: dinero(alMes, moneda) }),
      ganado !== 0 && renglon({ icono: 'chart-bar', color: 'morado', titulo: ganado > 0 ? 'Ha ganado hasta hoy' : 'Ha bajado hasta hoy', valor: dinero(Math.abs(ganado), moneda) }),
      !vencio && (aporte
        ? plegable({
          icono: 'calendar-blank', color: 'azul', titulo: nombreDelAporte, valor: dinero(aporte.monto, moneda),
          detalle: siguePagandose(aporte, [cuenta]) ? `${fecha(aporte.proximo)} · ${cadaCuanto(aporte)}` : 'Ya no quedan cuotas antes de que venza',
        },
        formAporte(ctx, cuenta, aporte),
        accion('Saltar el próximo', () => guardar({ fijos: [saltar(aporte).fijo] })),
        accion(vence ? 'Quitar cuota' : 'Quitar aporte', () => guardar({ fijos: [{ ...aporte, borrado: true }] }), 'peligro'))
        : plegable({ icono: 'calendar-blank', color: 'azul', titulo: vence ? 'Agregar cuota' : 'Agregar aporte automático', detalle: 'Si te lo rebajan en una fecha fija' }, formAporte(ctx, cuenta))),
      plegable({ icono: 'scales', color: 'gris', titulo: 'Actualizar saldo' },
        h('p', { class: 'nota' }, 'Escribe lo que dice hoy tu ahorro. La diferencia se anota como rendimientos, no como ingreso.'),
        formulario('Actualizar', (datos) => guardar(actualizarSaldo(estado, cuenta, leerMonto(datos.saldo), momento())), grupo(
          campo('Saldo de hoy', monto('saldo', { required: true, placeholder: '0' }))))),
      plegable({ icono: 'note-pencil', color: 'gris', titulo: vence ? 'Nombre y fecha en que vence' : 'Nombre, meta e interés' },
        formAhorro(ctx, cuenta, aporte),
        usada && !vence && !porQueNoCierra(estado, cuenta, hoy) && accion('Cerrar ahorro', () => guardar({ cuentas: [{ ...cuenta, terminado: hoy }] })),
        !usada && accion('Eliminar ahorro', () => guardar({ cuentas: [{ ...cuenta, borrado: true }], fijos: aporte ? [{ ...aporte, borrado: true }] : [] }), 'peligro'))),
    ritmo && h('p', { class: 'nota' }, ritmo),
    vencio ? alVencerlo(ctx, cuenta, saldo)
      : h('div', { class: 'botones' }, enlace('Guardar más', `#ahorro/${id}`), enlace(vence ? 'Sacar antes' : 'Sacar', `#ahorro/${id}/saco`)),
  ];
}

const conComa = (tasa = '') => String(tasa).replace('.', ',');

const formAhorro = ({ hoy, momento, guardar }, cuenta, aporte) => formulario('Guardar', (datos) => {
  const nueva = cuentaDesde({ ...datos, clase: 'ahorro' }, cuenta, momento());
  return guardar({ cuentas: [nueva], fijos: aporte ? [{ ...aporte, nombre: nueva.nombre }] : [] });
}, grupo(
  campo('Nombre', entrada('nombre', { value: cuenta?.nombre ?? '', required: true, placeholder: 'Multimoney' })),
  !cuenta && campo('Saldo de hoy', monto('saldo', { required: true, placeholder: '0' })),
  !cuenta && campo('Moneda', selector('moneda', MONEDAS)),
  cuenta?.vence ? campo('Vence', entrada('vence', { type: 'date', value: cuenta.vence, required: true }), { hoy }) : [
    campo('Meta', monto('meta', { value: comoTexto(cuenta?.meta?.monto), placeholder: 'Opcional' })),
    campo('Fecha de la meta', entrada('metaFecha', { type: 'date', value: cuenta?.meta?.fecha ?? '' }), { hoy }),
    campo('Interés anual, %', entrada('tasa', { inputmode: 'decimal', value: conComa(cuenta?.tasaAnual), placeholder: 'Opcional' })),
  ]));

function formAporte({ estado, hoy, guardar }, cuenta, aporte) {
  const debitos = debitosPara(estado, cuenta.moneda);
  if (!debitos.length) return h('p', { class: 'nota' }, 'Hace falta la cuenta de débito de donde sale. Agrégala en Ajustes.');
  return [
    h('p', { class: 'nota' }, 'En esa fecha lo anoto solo, sin preguntarte. Si un día no te lo rebajan, bórralo en Movimientos.'),
    debitos.some(({ moneda }) => moneda !== cuenta.moneda) && h('p', { class: 'nota' }, `El monto va en ${cuenta.moneda === 'CRC' ? 'colones' : 'dólares'}. Si sale de otra moneda, lo paso con el dólar de Ajustes.`),
    formulario('Guardar', (datos) => guardar({ fijos: [aporteDesde(estado, datos, cuenta, aporte, hoy)] }), grupo(
      campo('Monto', monto('monto', { value: comoTexto(aporte?.monto), required: true, placeholder: '0' })),
      campo('Sale de', selector('cuentaId', debitos.map((c) => [c.id, c.nombre]), aporte?.cuentaId)),
      campo('Próximo', entrada('proximo', { type: 'date', value: aporte?.proximo ?? '' }), { hoy }),
      campo('Se repite', selector('cadaMeses', cuenta.vence ? CADA_CUOTA : CADA, elegidoDeCada(aporte) ?? 'quincena')))),
  ];
}
