import { cadaCuanto, categoriaDeFijo, enOrden, siguePagandose, totales, usarApartado, verDeuda } from '../deudas.js';
import { fijosAlDia, rebajasDe } from '../eventos.js';
import { sumarMeses } from '../fechas.js';
import { abiertas } from '../motor.js';
import { topeQueLoCuenta } from '../presupuesto.js';
import { categoriasDe, deudaDesde, fijoDesde, prestamoPerdido } from '../registro.js';
import { resumenTarjeta } from '../tarjeta.js';
import {
  accion, cabecera, campo, comoTexto, enAmbas, enlace, entrada, fecha, ficha, formulario, grupo, h, interruptor, MONEDAS, monto, montos, plegable, renglon, selector, subtitulo, sumaEnAmbas, total, ver as verEn, verMontos,
} from '../ui.js';
import { alCambio, eleccionDeCategoria, filaDeMovimiento, importeDeFijo, loQueLleva, opcionesDeSaltar, simulador } from './comunes.js';

const CLASES = [['banco', 'Le debo a un banco'], ['me_prestaron', 'Le debo a una persona'], ['preste', 'Me deben']];
export const CADA = [['1', 'Cada mes'], ['quincena', 'Cada quincena'], ['2', 'Cada 2 meses'], ['3', 'Cada 3 meses'], ['6', 'Cada 6 meses'], ['12', 'Cada año']];

export const elegidoDeCada = (fijo) => fijo && (fijo.quincenal ? 'quincena' : String(fijo.cadaMeses));

export function deudas(ctx) {
  const { estado, hoy } = ctx;
  const { debo, meDeben } = totales(estado, hoy);
  const tarjetas = abiertas(estado, hoy).filter(({ clase }) => clase === 'credito');
  const nota = alCambio(estado);
  const prestamos = estado.deudas
    .map((deuda) => ({ deuda, ...verDeuda(deuda, estado.movimientos, hoy, sumarMeses(hoy, 2, 31)) }))
    .filter(({ saldo }) => saldo !== 0)
    .sort((a, b) => a.deuda.persona.localeCompare(b.deuda.persona));
  const apartados = estado.apartados.filter(({ estado: cual, fecha: dia }) => cual === 'activo' && !dia);

  return [
    cabecera('Deudas'),
    h('div', { class: 'fichero' }, ficha('coins', 'naranja', 'Debo', total(debo)), ficha('users', 'menta', 'Me deben', total(meDeben))),
    nota && h('p', { class: 'nota' }, nota),
    tarjetas.length > 0 && [subtitulo('Tarjetas'), grupo(tarjetas.map((cuenta) => filaDeTarjeta(ctx, cuenta)))],
    subtitulo('Préstamos'),
    grupo(
      prestamos.map((prestamo) => filaDePrestamo(ctx, prestamo)),
      plegable({ icono: 'plus', color: 'menta', titulo: 'Agregar uno que ya tenías', nuevo: true }, formDeuda(ctx))),
    h('div', { class: 'botones' }, enlace('Presté', '#prestamo/presto'), enlace('Me prestaron', '#prestamo/me_prestan')),
    subtitulo('Pagos fijos', h('a', { href: '#calendario' }, 'Ver calendario')),
    grupo(
      enOrden(fijosAlDia(estado, hoy)).filter((fijo) => siguePagandose(fijo, estado.cuentas)).map((fijo) => filaDeFijo(ctx, estado.fijos.find(({ id }) => id === fijo.id), fijo)),
      plegable({ icono: 'plus', color: 'menta', titulo: 'Agregar pago fijo', nuevo: true }, formFijo(ctx))),
    apartados.length > 0 && [subtitulo('Apartados'), grupo(apartados.map((apartado) => filaDeApartado(ctx, apartado)))],
  ];
}

function filaDeTarjeta({ estado, hoy }, cuenta) {
  const { movimientos, planes, dolar } = estado;
  const { cortes } = resumenTarjeta({ cuenta, movimientos, planes, hoy, dolar });
  const debe = (moneda) => cortes.reduce((suma, { pendiente }) => suma + pendiente[moneda], 0);
  const todo = { CRC: debe('CRC'), USD: debe('USD') };
  const proximo = cortes.find(({ pendiente }) => pendiente.CRC || pendiente.USD);
  return renglon({
    icono: 'credit-card', color: 'azul', titulo: cuenta.nombre, href: `#tarjeta/${cuenta.id}`,
    detalle: proximo ? `${montos(proximo.pendiente) === montos(todo) ? 'Vence' : verMontos(proximo.pendiente)} el ${fecha(proximo.vence)}` : 'Nada pendiente',
    ...sumaEnAmbas(todo),
  });
}

function detalleDe({ clase, tasaAnual }, saldo, cuota, moneda) {
  if (saldo < 0) return clase === 'preste' ? 'Te pagó de más' : 'Pagaste de más';
  if (clase === 'preste') return 'Te debe';
  return cuota ? `${verEn(cuota.monto, moneda)} el ${fecha(cuota.vence)}${tasaAnual ? ` · al\u00a0${String(tasaAnual).replace('.', ',')}\u00a0%` : ''}` : 'Le debes';
}

const NOTAS = {
  conInteres: 'Es un estimado. Al abonar, pídele al banco que lo aplique al principal y pregunta si cobra por adelantar.',
  banco: 'Para ver cuánto ahorras, escribe el interés anual en “Corregir saldo o datos”.',
  persona: 'Sin intereses, abonar solo te hace terminar antes.',
};

function siAbonoMas({ clase, moneda, tasaAnual, cuota, diaPago }, saldo, { vence }) {
  const nota = tasaAnual ? 'conInteres' : clase === 'banco' ? 'banco' : 'persona';
  return plegable({ titulo: '¿Y si abono más?' }, simulador({ saldo, tasaAnual, cuota }, moneda, (meses) => sumarMeses(vence, meses - 1, diaPago), NOTAS[nota]));
}

function filaDePrestamo(ctx, { deuda, saldo, cuotas: [cuota] }) {
  const { estado, momento, guardar } = ctx;
  const { id, clase, persona, moneda } = deuda;
  const suyo = clase === 'preste';
  const usada = estado.movimientos.some(({ deudaId }) => deudaId === id);
  return plegable({
    icono: clase === 'banco' ? 'bank' : 'users', color: suyo ? 'menta' : 'naranja', titulo: persona,
    detalle: detalleDe(deuda, saldo, cuota, moneda), ...enAmbas(Math.abs(saldo), moneda), clase: suyo ? 'entra' : '',
  },
  suyo && enlace('Me abonó', `#prestamo/abono_recibido/${id}`, 'principal'),
  !suyo && (cuota
    ? [enlace('Pagué la cuota', `#prestamo/abono_mio/${id}/${cuota.monto}`, 'principal'), enlace('Hice un abono extra', `#prestamo/abono_mio/${id}/extra`)]
    : enlace('Le aboné', `#prestamo/abono_mio/${id}`, 'principal')),
  !suyo && cuota && siAbonoMas(deuda, saldo, cuota),
  plegable({ titulo: 'Corregir saldo o datos' }, formDeuda(ctx, deuda, saldo, cuota)),
  suyo && saldo > 0 && accion('Ya no me va a pagar', async () => {
    if (confirm(`Los ${verEn(saldo, moneda)} pasan a ser un gasto. ¿Seguir?`)) await guardar(prestamoPerdido(deuda, saldo, momento()));
  }, 'peligro'),
  !usada && accion('Eliminar', () => guardar({ deudas: [{ ...deuda, borrado: true }] }), 'peligro'));
}

function formDeuda({ estado, hoy, momento, guardar }, deuda, saldo, cuota) {
  const clase = deuda ? { value: deuda.clase } : selector('clase', CLASES);
  const conCuota = h('div', { class: 'juntos' },
    campo('Cuota al mes', monto('cuota', { value: comoTexto(deuda?.cuota), placeholder: 'Opcional' })),
    campo('Próxima cuota', entrada('proximo', { type: 'date', value: cuota?.vence ?? deuda?.proximo ?? '' }), { hoy }));
  const tasa = campo('Interés anual, %', entrada('tasa', { inputmode: 'decimal', value: deuda?.tasaAnual === undefined ? '' : String(deuda.tasaAnual).replace('.', ','), placeholder: '0' }));
  const ver = () => {
    conCuota.hidden = clase.value === 'preste';
    tasa.hidden = clase.value !== 'banco';
  };
  ver();
  const form = formulario('Guardar', (datos) => guardar(deudaDesde(estado, {
    ...datos,
    ...(conCuota.hidden && { cuota: '' }),
    ...(tasa.hidden && { tasa: '' }),
  }, deuda, momento())), grupo(
    !deuda && campo('Clase', clase),
    campo('Nombre', entrada('persona', { value: deuda?.persona ?? '', required: true, placeholder: 'Banco o persona' })),
    campo('Se debe hoy', monto('saldo', { value: deuda && comoTexto(Math.max(0, saldo)), required: true, placeholder: '0' })),
    !deuda && campo('Moneda', selector('moneda', MONEDAS)),
    conCuota, tasa));
  form.addEventListener('change', ver);
  return form;
}

function filaDeFijo(ctx, guardado, fijo) {
  const { estado, hoy, guardar } = ctx;
  const cuando = `${fecha(fijo.proximo)} · ${cadaCuanto(fijo)}`;
  const rebajas = rebajasDe(estado, guardado, hoy).map(({ m }) => m).sort((a, b) => b.fecha.localeCompare(a.fecha));
  if (fijo.destinoId) {
    return renglon({ icono: 'piggy-bank', color: 'verde', titulo: `Traspaso a ${fijo.nombre}`, ...enAmbas(fijo.monto, fijo.moneda), detalle: cuando, href: '#ahorros' });
  }
  const apartado = estado.apartados.some(({ fijoId, estado: cual }) => fijoId === fijo.id && cual === 'activo');
  return plegable({
    icono: 'calendar-blank', color: 'azul', titulo: fijo.nombre, ...importeDeFijo(estado, fijo),
    detalle: [cuando, fijo.automatico && 'se cobra solo', loQueLleva(fijo)].filter(Boolean).join(' · '),
  },
  rebajas.map((m) => filaDeMovimiento(estado, m)),
  fijo.proximo !== guardado.proximo && h('p', { class: 'nota' }, `Con eso ya quedó pagado el del ${fecha(guardado.proximo)}.`),
  enlace('Ya lo pagué', `#fijo/${fijo.id}`, 'principal'),
  apartado && enlace('Lo pagué con lo apartado', `#fijo/${fijo.id}/apartado`),
  plegable({ titulo: 'Esta vez no lo pago' }, opcionesDeSaltar(ctx, fijo)),
  plegable({ titulo: 'Cambiar datos' }, formFijo(ctx, guardado)),
  accion('Eliminar', () => guardar({ fijos: [{ ...guardado, borrado: true }] }), 'peligro'));
}

function formFijo({ estado, guardar, hoy }, fijo) {
  const suya = fijo ? categoriaDeFijo(fijo, estado.movimientos) : {};
  const categoria = eleccionDeCategoria(estado, suya);
  categoria.ajustar({ tipo: 'gasto' });
  const yaTiene = h('p', { class: 'nota' }, 'Ahí ya pusiste un tope. No se suma dos veces: cuenta el mayor de los dos.');
  const enColones = h('div', { class: 'juntos' }, interruptor('El BAC lo cobra en colones', 'enColones', Boolean(fijo?.enColones)),
    h('p', { class: 'nota renglon' }, 'Como un seguro en dólares que te llega en colones. Uso la venta del dólar del BAC de ese día.'));
  const ver = (elegida) => {
    yaTiene.hidden = !topeQueLoCuenta(categoriasDe(estado.categorias), elegida);
    enColones.hidden = elegida.moneda !== 'USD';
  };
  ver({ ...suya, moneda: fijo?.moneda });
  const form = formulario('Guardar', (datos) => guardar({ fijos: [fijoDesde(datos, fijo)] }), grupo(
    campo('Nombre', entrada('nombre', { value: fijo?.nombre ?? '', required: true, placeholder: 'Internet' })),
    campo('Monto', monto('monto', { value: comoTexto(fijo?.monto), required: true, placeholder: '0' })),
    campo('Moneda', selector('moneda', MONEDAS, fijo?.moneda)),
    enColones,
    campo('Próximo pago', entrada('proximo', { type: 'date', value: fijo?.proximo ?? '' }), { hoy }),
    campo('Se paga', selector('cadaMeses', CADA, elegidoDeCada(fijo))),
    interruptor('Se cobra solo', 'automatico', Boolean(fijo?.automatico)),
    h('p', { class: 'nota renglon' }, 'Como Spotify o iCloud: no te lo recuerdo. Solo pregunto si el precio cambia o si no llega el cobro.')),
  h('p', { class: 'nota' }, '¿En qué categoría va? Se suma sola a su presupuesto.'), categoria.nodo, yaTiene);
  form.addEventListener('change', () => ver(Object.fromEntries(new FormData(form))));
  return form;
}

export function filaDeApartado({ guardar }, apartado) {
  const activo = apartado.estado === 'activo';
  const pasar = (destino) => () => guardar({ apartados: [usarApartado(apartado, destino)] });
  return plegable({
    icono: 'wallet', color: 'amarillo', titulo: apartado.nombre ?? 'Apartado', detalle: activo ? 'Para pagarlo después' : 'Ahorro',
    ...enAmbas(apartado.monto, apartado.moneda),
  },
  activo && accion('Pasarlo a ahorro', pasar('ahorro')),
  accion('Dejarlo disponible', pasar('liberar')));
}
