import { conviene, cuentasHasta, loQuePasaEn } from '../conviene.js';
import { quincenasPendientes } from '../cuadre.js';
import { tasaDel } from '../dinero.js';
import { fuentesDe } from '../eventos.js';
import { entregar, resumenTexto, sinNumeros } from '../exportar.js';
import { sumarDias } from '../fechas.js';
import { categoriasDe, leerMonto } from '../registro.js';
import { accion, cabeceraHoja, campo, comoTexto, dinero, entrada, fecha, formulario, grupo, h, MONEDAS, monto, plegable, renglon, selector, subtitulo, total, ver } from '../ui.js';
import { loQueViene } from './calendario.js';
import { eleccionDeCategoria, eleccionDeFuente, iconoDeCategoria, rangoDe } from './comunes.js';

const NOMBRES_A_LA_VISTA = 2;
const VEREDICTOS = {
  dale: { icono: 'check-circle', color: 'menta', titulo: 'Dale, te alcanza' },
  espera: { icono: 'calendar-blank', color: 'amarillo' },
  justo: { icono: 'scales', color: 'amarillo', titulo: 'Te alcanza, pero quedas justo' },
  no: { icono: 'x-circle', color: 'rojo', titulo: 'No te conviene' },
};

let pregunta;

const enPalabras = (nombres) => new Intl.ListFormat('es').format(nombres.length > NOMBRES_A_LA_VISTA + 1
  ? [...nombres.slice(0, NOMBRES_A_LA_VISTA), `${nombres.length - NOMBRES_A_LA_VISTA} más`] : nombres);

function dondeVa(estado, hoy, { categoriaId, subtipoId, apartadoId }) {
  const { categorias } = estado;
  const fuente = fuentesDe(estado, hoy).find(({ id }) => id === apartadoId);
  const categoria = categoriasDe(categorias).find(({ id }) => id === categoriaId);
  const tipo = categoria?.subtipos.find(({ id }) => id === subtipoId);
  return { fuente, categoria, tipo };
}

function filaDeCompra(estado, hoy, compra, { extra, tope, compra: pagado }, vence) {
  const { fuente, categoria, tipo } = dondeVa(estado, hoy, compra);
  const limite = fuente ? `lo de ${fuente.nombre}` : `tu tope de ${(tipo?.presupuesto ? tipo : categoria)?.nombre}`;
  const contraSuTope = tope !== undefined && (extra ? `Te pasas ${total(extra)} de ${limite}${fuente?.fijo ? ', y eso baja el siguiente' : ''}` : `Cabe en ${limite}`);
  const despues = extra > 0 && !pagado && `todavía no pesa: se paga el ${fecha(vence)}`;
  const detalle = [contraSuTope, despues].filter(Boolean).join(' · ');
  return {
    icono: 'shopping-bag', color: 'rosa', titulo: compra.que || 'Esta compra', ...(detalle && { detalle: `${detalle[0].toUpperCase()}${detalle.slice(1)}` }),
    ...(!despues && { valor: pagado ? `−${total(pagado)}` : total(0) }),
  };
}

function conQuePagar(estado, hoy, { clase, cuenta, vence, porque, tarjeta, cupo }) {
  if (clase === 'credito') {
    const dias = (Date.parse(vence) - Date.parse(hoy)) / 86400000;
    return { icono: 'credit-card', color: 'azul', titulo: `Con crédito: ${cuenta.nombre}`, detalle: `Se paga el ${fecha(vence)}, en ${dias} días. Págala completa para no pagar intereses` };
  }
  const sinCupo = cupo > 0 ? `A ${tarjeta?.nombre} solo le quedan ${ver(cupo, tarjeta?.limite.moneda, tasaDel(estado.dolar, hoy)?.compra)} de cupo` : `${tarjeta?.nombre} ya no tiene cupo`;
  const motivo = { cupo: sinCupo, atrasada: `${tarjeta?.nombre} tiene un pago vencido, y ahí te cobraría intereses` }[porque];
  return { ...(cuenta.efectivo ? { icono: 'wallet', color: 'verde' } : { icono: 'bank', color: 'menta' }), titulo: `Con débito: ${cuenta.nombre}`, ...(motivo && { detalle: motivo }) };
}

function loQueEntra(entradas, otros) {
  const quincenas = entradas > 1 ? `Tus ${entradas} quincenas` : entradas === 1 && 'Tu quincena';
  return otros ? (quincenas ? `${quincenas} y lo demás que esperas` : 'Lo que esperas') : quincenas;
}

function filaDeQuincena({ tramo, compra, queda, entra, sale }, i, camino) {
  const conEsta = compra > (camino[i - 1]?.compra ?? 0) ? ' con tu compra' : '';
  const flujo = [entra > 0 && `entra\u00a0${total(entra)}`, sale > 0 && `sale\u00a0${total(sale)}${conEsta}`].filter(Boolean).join(' · ') || 'no entra ni sale nada';
  return {
    icono: 'calendar-blank', color: queda < 0 ? 'rojo' : 'azul', titulo: rangoDe(tramo), detalle: `${flujo[0].toUpperCase()}${flujo.slice(1)}`,
    valor: total(queda), clase: queda < 0 ? 'mal' : '',
  };
}

const conSigno = (monto) => `${monto > 0 ? '+' : '−'}${total(Math.abs(monto))}`;

function filasDeQuincena(estado, hoy, compra, medio, cada, antes) {
  const { pagos, otros, gastos, compra: suya } = loQuePasaEn(cada, antes);
  const { fuente } = dondeVa(estado, hoy, compra);
  const categorias = categoriasDe(estado.categorias);
  const deTope = ({ id, tipos, monto: suma }) => {
    const categoria = categorias.find((otra) => otra.id === id);
    const [icono, color] = iconoDeCategoria(categoria);
    const nombreDe = (tipo) => categoria.subtipos.find((otro) => otro.id === tipo).nombre;
    return { icono, color, titulo: categoria.nombre, detalle: tipos.map((tipo) => `${nombreDe(tipo.id)} ${total(tipo.queda)}`).join(', ') || 'Lo que queda de su tope', valor: conSigno(suma) };
  };
  const dePago = (pago) => {
    const { icono, color, titulo } = loQueViene(pago, hoy);
    return { icono, color, titulo, detalle: pago.fecha < hoy ? `Venció el ${fecha(pago.fecha)}` : fecha(pago.fecha), valor: conSigno(pago.monto) };
  };
  return [
    ...pagos.filter(({ monto: cambio }) => cambio > 0).map(dePago),
    otros > 0 && { icono: 'arrow-down-left', color: 'menta', titulo: 'Otros ingresos', detalle: 'Lo que esperas', valor: conSigno(otros) },
    ...pagos.filter(({ monto: cambio }) => cambio < 0).map(dePago),
    ...gastos.map(deTope),
    suya < 0 && { icono: 'shopping-bag', color: 'rosa', titulo: compra.que || 'Esta compra', ...(medio.vence && { detalle: `Se paga el ${fecha(medio.vence)}` }), valor: conSigno(suya) },
    suya > 0 && { ...(fuente.fijo ? { icono: 'calendar-blank', color: 'azul' } : { icono: 'gift', color: 'morado' }), titulo: `Ya pagado de ${fuente.nombre}`, detalle: 'Con tu compra', valor: conSigno(suya) },
  ].filter(Boolean);
}

export function explicar(estado, hoy, compra) {
  const r = conviene(estado, hoy, compra);
  const { ahora, espera, medio, puede, tramos, veredicto, ideal, minimo } = r;
  const { queda, tramo } = ahora;
  const { tienes, entra, quincenas, otros, pagos, fechas, gastos } = cuentasHasta(r, ahora);
  const antes = `antes del ${fecha(sumarDias(tramo.hasta, 1))}`;
  const hoyDia = espera || veredicto === 'no';
  const yaBajo = [minimo, ideal].find((limite) => tramos.some((suyo) => suyo.queda < limite));
  const falta = queda < minimo ? `. Lo mínimo es dejar ${total(minimo)}` : queda < ideal ? `. Lo ideal es dejar ${total(ideal)}` : '';
  const quedaria = queda < 0 ? `${hoyDia ? 'Hoy te' : 'Te'} faltarían ${total(-queda)} ${antes}`
    : medio.clase === 'ninguno' ? 'Hoy no te alcanza en una sola cuenta ni te cabe en la tarjeta' : `${hoyDia ? 'Hoy lo' : 'Lo'} menos que te queda es ${total(queda)}, ${antes}${falta}`;
  const sinTopes = tramos[0].categorias.every(({ queda: suya }) => suya === undefined);
  return {
    ...VEREDICTOS[veredicto], ...(espera && { titulo: `Mejor espera al ${fecha(espera.desde)}` }), detalle: quedaria, hasta: fecha(tramo.hasta),
    filas: [
      { icono: 'wallet', color: 'menta', titulo: 'Tienes hoy', valor: total(tienes) },
      entra > 0 && { icono: 'arrow-down-left', color: 'menta', titulo: 'Te entra', detalle: loQueEntra(quincenas, otros), valor: `+${total(entra)}` },
      pagos.monto > 0 && { icono: 'calendar-blank', color: 'azul', titulo: 'Pagos y cuotas', detalle: enPalabras(pagos.nombres), valor: `−${total(pagos.monto)}` },
      gastos > 0 && { icono: 'chart-bar', color: 'morado', titulo: 'Tus gastos de siempre', detalle: 'Lo que queda de tus topes', valor: `−${total(gastos)}` },
      fechas.monto > 0 && { icono: 'gift', color: 'morado', titulo: enPalabras(fechas.nombres), detalle: 'Lo que apartaste', valor: `−${total(fechas.monto)}` },
      filaDeCompra(estado, hoy, compra, ahora, medio.vence),
      { ...(queda < 0 ? { icono: 'x-circle', color: 'rojo' } : queda < ideal ? { icono: 'scales', color: 'amarillo' } : { icono: 'shield-check', color: 'verde' }), titulo: queda < 0 ? 'Te faltan' : 'Te quedan', valor: total(Math.abs(queda)), clase: queda < 0 ? 'mal' : '' },
    ].filter(Boolean),
    ...(espera && { espera: { icono: 'calendar-blank', color: 'menta', titulo: `Si esperas al ${fecha(espera.desde)}`, detalle: 'Lo menos que te queda', valor: total(espera.queda) } }),
    camino: ahora.camino.map((cada, i, camino) => ({ ...filaDeQuincena(cada, i, camino), filas: filasDeQuincena(estado, hoy, compra, medio, cada, camino[i - 1]) })),
    ...(puede && { pago: { titulo: espera ? 'Si la compras hoy, págala así' : 'Págala así', fila: conQuePagar(estado, hoy, medio) } }),
    notas: [
      quincenasPendientes(estado, hoy).some((dia) => dia < hoy) && 'Todavía no has confirmado tu quincena en Inicio, así que no la cuento.',
      yaBajo !== undefined && `Aunque no la compres, ya vas a quedar por debajo de ${total(yaBajo)}.`,
      sinTopes && 'No tienes topes en Categorías, así que no cuento tus gastos del día a día.',
    ].filter(Boolean),
  };
}

const taparNombres = (lista) => lista.map(({ nombre, ...suyo }) => ({ ...suyo, nombre: sinNumeros(nombre) }));

export function preguntaParaIA(estado, hoy, { que, ...datos }) {
  const compra = { ...datos, que: sinNumeros(que) };
  const tapado = {
    ...estado, cuentas: taparNombres(estado.cuentas), fijos: taparNombres(estado.fijos), apartados: taparNombres(estado.apartados),
    deudas: estado.deudas.map((deuda) => ({ ...deuda, persona: sinNumeros(deuda.persona) })),
    categorias: taparNombres(categoriasDe(estado.categorias)).map((categoria) => ({ ...categoria, subtipos: taparNombres(categoria.subtipos) })),
  };
  const { titulo, detalle, hasta, filas, espera, camino, pago, notas } = explicar(tapado, hoy, compra);
  const { fuente, categoria, tipo } = dondeVa(tapado, hoy, compra);
  const linea = ({ titulo: suyo, detalle: suDetalle, valor }) => `- ${suyo}${valor ? `: ${valor}${suDetalle ? ` (${suDetalle})` : ''}` : suDetalle ? `. ${suDetalle}` : ''}`;
  const donde = [categoria?.nombre, tipo?.nombre].filter(Boolean).join(', ');
  return [
    [
      '# ¿Me conviene comprar esto?',
      `Quiero comprar ${compra.que || 'algo'} por ${dinero(compra.monto, compra.moneda)}${donde && `, en ${donde}`}${fuente ? `, ${fuente.fijo ? 'por cuenta de mi pago fijo' : 'para'} ${fuente.nombre}` : ''}.`,
      `Mi app dice: ${titulo}. ${detalle}.`,
      '',
      `Sus cuentas hasta el ${hasta}:`,
      ...filas.map(linea),
      ...[espera, pago?.fila].filter(Boolean).map(linea),
      ...notas.map((nota) => `- ${nota}`),
      '',
      'Cómo quedaría cada quincena si la compro hoy:',
      ...camino.flatMap((cada) => [linea(cada), ...cada.filas.map((fila) => `  ${linea(fila)}`)]),
      '',
      'Con todos mis datos de abajo, dime si es un gasto inteligente ahora, si me conviene esperar y con qué pagarlo.',
      'Busca lo que mi app no ve: gastos que se repiten sin tope, fechas que vienen y compras parecidas que ya hice.',
      'Sé directo: si es mala idea, dímelo.',
    ].join('\n'),
    resumenTexto(estado, hoy),
  ].join('\n\n');
}

export function meConviene({ estado, hoy, volver }) {
  const resultado = h('div', { role: 'status' });
  const responder = () => {
    const r = explicar(estado, hoy, pregunta);
    resultado.replaceChildren(...[
      grupo(renglon(r)),
      subtitulo(`Las cuentas hasta el ${r.hasta}`), grupo(r.filas.map(renglon), r.espera && renglon(r.espera)),
      subtitulo('Si la compras hoy, así quedas'), grupo(r.camino.map(({ filas, ...cada }) => (filas.length ? plegable(cada, grupo(filas.map(renglon))) : renglon(cada)))),
      h('p', { class: 'nota' }, 'Toca una quincena para ver qué entra y qué sale.'),
      r.pago && [subtitulo(r.pago.titulo), grupo(renglon(r.pago.fila))],
      r.notas.map((nota) => h('p', { class: 'nota' }, nota)),
      h('p', { class: 'nota' }, 'Yo reviso si la plata alcanza. Si vale la pena, lo decides tú.'),
      accion('Preguntarle a mi IA', () => entregar(`me-conviene-${hoy}.txt`, preguntaParaIA(estado, hoy, pregunta))),
    ].flat(Infinity).filter(Boolean));
  };
  const previa = pregunta ?? {};
  const categoria = eleccionDeCategoria(estado, previa);
  categoria.ajustar({ tipo: 'gasto' });
  const fuente = eleccionDeFuente(estado, hoy, { apartadoId: fuentesDe(estado, hoy).find(({ id }) => id === previa.apartadoId)?.id }, hoy);
  fuente.ajustar(true);
  const formularioDeCompra = formulario('¿Me conviene?', ({ monto: escrito, ...datos }) => {
    const nueva = { ...datos, que: datos.que.trim(), monto: leerMonto(escrito) };
    explicar(estado, hoy, nueva);
    pregunta = nueva;
    responder();
    resultado.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  },
  grupo(
    campo('¿Qué es?', entrada('que', { value: previa.que ?? '', placeholder: 'Proteína' })),
    campo('Cuesta', monto('monto', { value: comoTexto(previa.monto), required: true, placeholder: '0' })),
    campo('Moneda', selector('moneda', MONEDAS, previa.moneda))),
  h('p', { class: 'nota' }, 'Si eliges su categoría, miro también su tope.'), categoria.nodo, fuente.nodo);
  if (pregunta) responder();
  return [cabeceraHoja('¿Me conviene?', volver, { icono: 'caret-left', texto: 'Volver' }), formularioDeCompra, resultado];
}
