import { DEUDAS, gastosEn, ingresosEn } from '../analisis.js';
import { quincenasPendientes } from '../cuadre.js';
import { comoLoCobran, conSuPrecio, faltaDe, fijosPendientes, saltar, usarApartado } from '../deudas.js';
import { deDonde, fijosAlDia, fuenteDeCategoria, fuentesDe } from '../eventos.js';
import { sumarDias } from '../fechas.js';
import { costoDe, entra, esAutomatico, gastoDevuelto, ladosEn } from '../movimientos.js';
import { compromisosEsperados, INGRESOS } from '../presupuesto.js';
import { proyectar } from '../proyeccion.js';
import { categoriasDe, leerMonto, pagarFijo, quincenaConfirmada } from '../registro.js';
import { sinProcesar } from '../tarjeta.js';
import {
  aceptarFijo, correoAtrasado, cuentasDeTraspaso, esSinpe, faltanPorRevisar, fijoSugerido, gastosParaDevolver, noEsFijo, nombreDeRegla,
} from '../revision.js';
import {
  accion, campo, dinero, elDia, enAmbas, enlace, fecha, fichas, formulario, grupo, h, mesDe, momentoLocal, monedaElegida, monto, plegable, renglon, rueda, segmentos, selector, SIMBOLOS, total, ver,
} from '../ui.js';

const DIAS_PARA_ANOTAR = 7;
const SIN_ICONO = ['tag', 'gris'];
const DIVIDIDO = ['scissors', 'morado'];
const AHORRO = ['piggy-bank', 'verde'];
const POR_CATEGORIA = {
  transporte: ['car', 'azul'],
  comida: ['fork-knife', 'naranja'],
  casa: ['house', 'verde'],
  compras: ['shopping-bag', 'rosa'],
  salud: ['heartbeat', 'rojo'],
  entretenimiento: ['film-slate', 'morado'],
  finanzas: ['coins', 'amarillo'],
  ingresos: ['arrow-down-left', 'menta'],
  [DEUDAS]: ['coins', 'amarillo'],
};
const POR_TIPO = {
  gasto: ['Gasto', ...SIN_ICONO],
  ingreso: ['Ingreso', 'arrow-down-left', 'menta'],
  traslado: ['Traspaso', 'arrows-left-right', 'azul'],
  de_paso_entrada: ['De paso', 'users', 'gris'],
  de_paso_salida: ['De paso', 'users', 'gris'],
  presto: ['Presté', 'users', 'amarillo'],
  me_prestan: ['Me prestaron', 'users', 'amarillo'],
  abono_mio: ['Pagué un préstamo', 'users', 'amarillo'],
  abono_recibido: ['Me pagaron un préstamo', 'users', 'amarillo'],
  ajuste_mas: ['Ajuste', 'scales', 'gris'],
  ajuste_menos: ['Ajuste', 'scales', 'gris'],
};

export function iconoDeCategoria({ id, icono, color } = {}) {
  const [porDefecto, suColor] = POR_CATEGORIA[id] ?? SIN_ICONO;
  return [icono ?? porDefecto, color ?? suColor];
}

export const modoDePeriodo = () => (localStorage.getItem('periodo') === 'mes' ? 'mes' : 'quincena');

export const rangoDe = ({ desde, hasta }) => `${desde.slice(0, 7) === hasta.slice(0, 7) ? Number(desde.slice(8)) : fecha(desde)} al ${fecha(hasta)}`;

export const selectorDePeriodo = (alCambiar) => h('div', {
  onchange: ({ target }) => {
    localStorage.setItem('periodo', target.value);
    alCambiar();
  },
}, segmentos('periodo', [['quincena', 'Quincena'], ['mes', 'Mes']], modoDePeriodo()));

export const selectorDeMoneda = ({ estado, pintar }) => estado.config.tasaRef > 0 && h('div', {
  role: 'group',
  'aria-label': 'Ver los totales en',
  onchange: ({ target }) => {
    localStorage.setItem('moneda', target.value);
    pintar();
  },
}, segmentos('totales', SIMBOLOS, monedaElegida(), 'monedas'));

export const faltaElDolar = () => grupo(renglon({ icono: 'currency-dollar', color: 'naranja', titulo: 'Falta el precio del dólar', detalle: 'Escríbelo en Ajustes para poder sumar tus cuentas', href: '#ajustes' }));

export const alCambio = ({ config: { tasaRef } }) => monedaElegida() === 'USD' && `Totales en dólares, a ${dinero(Math.round(tasaRef * 100))} cada uno.`;

export function nombreDePeriodo(modo, periodo) {
  if (modo === 'quincena') return rangoDe(periodo);
  const nombre = new Intl.DateTimeFormat('es-CR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${periodo.hasta}T00:00Z`));
  return `${nombre[0].toUpperCase()}${nombre.slice(1)} ${periodo.hasta.slice(0, 4)}`;
}

export const tituloDePeriodo = (modo, periodo) => h('strong', null, nombreDePeriodo(modo, periodo), modo === 'mes' && h('small', null, rangoDe(periodo)));

export function conBarra(fila, parte, colorDeTope) {
  const barra = h('span', { class: `medida ${colorDeTope ?? 'menta'}` });
  barra.style.width = `${parte > 0 ? Math.min(100, Math.max(1, parte * 100)) : 0}%`;
  fila.classList.add('con-barra');
  fila.append(h('span', { class: `carril ${colorDeTope ? 'limite' : ''}` }, barra));
  return fila;
}

export const porDias = ({ dias, precio }, escribir = total) => `${dias} ${dias === 1 ? 'día' : 'días'} × ${escribir(precio)}`;

export function contraTope({ gastado, tope, queda, porPagar = 0, propio = tope, dias, precio }, cerrado) {
  if (tope === undefined) return { detalle: 'Sin tope' };
  const falta = porPagar > 0 && `Falta pagar ${total(porPagar)}`;
  const reservado = falta && !(queda > 0);
  const resta = queda > 0 ? `${cerrado ? 'Sobraron' : 'Quedan'} ${total(queda)} de ${total(tope)}` : !reservado && 'Llegaste al tope';
  const lleva = queda === undefined ? !falta && 'Ya pagaste lo fijo' : queda < 0 ? `Te pasaste por ${total(-queda)}` : resta;
  const cerca = tope > 0 && queda * 5 <= propio && !reservado && dias === undefined;
  return {
    parte: tope ? gastado / tope : Number(gastado > 0), color: queda < 0 ? 'rojo' : cerca ? 'amarillo' : 'menta', clase: queda < 0 ? 'mal' : '',
    detalle: [lleva, falta, dias !== undefined && porDias({ dias, precio })].filter(Boolean).join(' · '),
  };
}

export function filaDeDeudas(estado, periodo, hoy, { categorias }) {
  const cerrado = periodo.hasta < hoy;
  const pagado = categorias.find(({ id }) => id === DEUDAS)?.monto ?? 0;
  const falta = cerrado ? 0 : compromisosEsperados(estado, periodo, hoy).falta;
  const [icono, color] = iconoDeCategoria({ id: DEUDAS });
  return pagado + falta > 0 && renglon({
    icono, color, titulo: 'Cuotas y préstamos', detalle: falta > 0 ? `Faltan ${total(falta)} por pagar` : cerrado ? 'Lo que pagaste' : 'Nada más por pagar',
    valor: total(pagado), href: `#analisis/${periodo.id}/${DEUDAS}`,
  });
}

export function contraLimite({ id, limite }, cupo, tasa) {
  if (!limite) return { detalle: 'Ponle su límite para ver cuánto te queda', href: '#ajustes' };
  if (cupo === undefined) return { detalle: 'Escribe el tipo de cambio en Ajustes', href: '#ajustes' };
  const parte = 1 - cupo / limite.monto;
  return {
    href: `#tarjeta/${id}`, parte, color: cupo < 0 ? 'rojo' : parte >= 0.8 ? 'amarillo' : 'menta', clase: cupo < 0 ? 'mal' : '',
    ...enAmbas(Math.abs(cupo), limite.moneda, tasa), detalle: `${cupo < 0 ? 'Te pasaste del límite' : 'Disponibles'} de ${ver(limite.monto, limite.moneda, tasa)}`,
  };
}

export const nombreDeTipo = (tipo) => POR_TIPO[tipo]?.[0] ?? tipo;

export const signo = (m) => (entra(m) ? '+' : '');

export function importe({ monto, moneda, montoCuenta, montoDestino, monedaDestino }) {
  const enSuPar = montoCuenta || (monedaDestino && monedaDestino !== moneda && montoDestino);
  if (!enSuPar) return enAmbas(monto, moneda);
  const [colones, dolares] = moneda === 'USD' ? [enSuPar, monto] : [monto, enSuPar];
  return enAmbas(colones, 'CRC', colones / dolares);
}

export function loQueMueve(m, cuenta) {
  const { valor, otra } = importe(m);
  const lado = cuenta && ladosEn(cuenta, m)[0];
  const suma = lado ? lado.signo > 0 : entra(m);
  return { valor: `${suma ? '+' : lado ? '−' : ''}${valor}`, otra, clase: suma ? 'entra' : '' };
}

const DE_SINPE = { gasto: 'SINPE enviado', ingreso: 'SINPE recibido' };
const DIRECTOS = { gasto: 'Transferencia enviada', ingreso: 'Transferencia recibida' };
const nombreDe = (m) => (esSinpe(m) && (m.directo ? DIRECTOS : DE_SINPE)[m.tipo]) || nombreDeTipo(m.tipo);

export const preguntaDeTraspaso = ([{ nombre }, ...otras]) => (otras.length ? '¿A cuál de tus cuentas lo pasaste?' : `¿Lo pasaste a ${nombre}?`);

export function eleccionDeCategoria({ cuentas, categorias }, { categoriaId, subtipoId }) {
  const todas = categoriasDe(categorias);
  const subtipos = h('div', null);
  const pintar = (id, elegido) => {
    const opciones = todas.find((c) => c.id === id)?.subtipos.map((s) => [s.id, s.nombre]) ?? [];
    subtipos.replaceChildren(...(opciones.length ? [fichas('subtipoId', opciones, elegido)] : []));
  };
  pintar(categoriaId, subtipoId);
  const nodo = h('div', {
    onchange: ({ target }) => { if (target.name === 'categoriaId') pintar(target.value); },
  }, rueda('categoriaId', todas.map((c) => [c.id, c.nombre, ...iconoDeCategoria(c)]), categoriaId), subtipos);
  let deIngreso;
  return {
    nodo,
    ajustar({ tipo, cuentaId }) {
      nodo.hidden = !['gasto', 'ingreso'].includes(tipo);
      const esIngreso = tipo === 'ingreso' && cuentas.find(({ id }) => id === cuentaId)?.clase !== 'credito';
      if (nodo.hidden || esIngreso === deIngreso) return;
      const propia = deIngreso === undefined ? categoriaId : undefined;
      const elegida = propia ?? (esIngreso ? INGRESOS : undefined);
      deIngreso = esIngreso;
      for (const opcion of nodo.querySelectorAll('[name=categoriaId]')) {
        opcion.closest('label').hidden = (opcion.value === INGRESOS) !== esIngreso && opcion.value !== propia;
        opcion.checked = opcion.value === elegida;
      }
      pintar(elegida, propia && subtipoId);
    },
  };
}

export function nombreDeFuente({ id, nombre, fecha: dia, monto: queda, moneda }) {
  const esPago = esAutomatico({ id });
  return `${nombre}${esPago ? ` del ${fecha(dia)}` : ''} · ${queda > 0 ? `quedan ${ver(queda, moneda)}` : esPago ? 'ya pagado' : 'ya no queda nada'}`;
}

export function eleccionDeFuente(estado, hoy, { id, apartadoId }, desde = sumarDias(hoy, -DIAS_PARA_ANOTAR)) {
  const sinElla = { ...estado, movimientos: estado.movimientos.filter((otro) => otro.id !== id) };
  const fuentes = fuentesDe(sinElla, hoy, { desde, suya: apartadoId });
  const elegida = fuentes.some((fuente) => fuente.id === apartadoId) ? apartadoId : '';
  const lista = selector('apartadoId', [['', 'Un gasto normal'], ...fuentes.map((fuente) => [fuente.id, nombreDeFuente(fuente)])], elegida);
  const suCampo = campo('¿De qué sale?', lista, { alto: true });
  const resaltar = () => suCampo.classList.toggle('elegido', Boolean(lista.value));
  resaltar();
  lista.addEventListener('change', resaltar);
  let decidida = Boolean(elegida);
  suCampo.addEventListener('change', () => { decidida = true; });
  return {
    campo: suCampo,
    nodo: grupo(suCampo),
    elegida: () => lista.value,
    ajustar(visible) {
      suCampo.hidden = !visible || !fuentes.length;
      this.nodo.hidden = suCampo.hidden;
    },
    proponer(categoria) {
      if (decidida) return;
      lista.value = fuenteDeCategoria(estado, fuentes, categoria);
      lista.dispatchEvent(new Event('change'));
    },
  };
}

export function eleccionDeGasto(estado, m, vacio, elegido = m.devuelveId) {
  const gastos = gastosParaDevolver(estado, m);
  const opciones = gastos.map(({ m: gasto }) => [gasto.id, `${rotulo(estado, gasto).titulo} · ${ver(gasto.monto, gasto.moneda)} · ${fecha(gasto.fecha)}`]);
  return {
    gastos,
    nodo: gastos.length ? grupo(campo('¿Cuál gasto te devuelven?', selector('devuelveId', [['', vacio], ...opciones], elegido), { alto: true }))
      : h('p', { class: 'nota' }, 'No hay un gasto de los últimos tres meses donde quepa ese monto.'),
  };
}

export function eleccionDeCuenta(estado, m, elegida) {
  const cuentas = cuentasDeTraspaso(estado, m);
  return cuentas.length ? grupo(campo('¿Cuál cuenta?', selector('ahorroId', cuentas.map(({ id, nombre }) => [id, nombre]), elegida)))
    : h('div', null, h('p', { class: 'nota' }, `Primero agrega esa cuenta${m.moneda ? ` en ${m.moneda === 'CRC' ? 'colones' : 'dólares'}` : ''}, o tu ahorro.`), enlace('Ir a Ahorros', '#ahorros'));
}

function divisionDe({ tipo, monto, moneda, partes }) {
  const tuyo = partes.reduce((total, parte) => total + (parte.tipo === tipo ? parte.monto : 0), 0);
  return `Dividido en ${partes.length}${tuyo < monto ? `, ${ver(tuyo, moneda)} tuyos` : ''}`;
}

export function rotulo(estado, m) {
  const { cuentas, categorias, deudas = [], movimientos = [] } = estado;
  const cuenta = cuentas.find(({ id }) => id === m.cuentaId);
  const destino = m.tipo === 'traslado' && cuentas.find(({ id }) => id === m.destinoId);
  const sacado = destino && cuenta?.clase === 'ahorro';
  const categoria = categoriasDe(categorias).find(({ id }) => id === m.categoriaId);
  const subtipo = categoria?.subtipos.find(({ id }) => id === m.subtipoId);
  const devuelto = gastoDevuelto(movimientos, m);
  const tipo = devuelto ? `Devolución de ${rotulo(estado, devuelto).titulo}`
    : sacado ? `Traspaso desde ${cuenta.nombre}` : destino ? `${destino.clase === 'credito' ? 'Pago de' : 'Traspaso a'} ${destino.nombre}` : nombreDe(m);
  const persona = deudas.find(({ id }) => id === m.deudaId)?.persona;
  const fuente = deDonde(estado, m.apartadoId);
  const [titulo, ...resto] = new Set([persona, m.comercio, m.descripcion, subtipo?.nombre, categoria?.nombre ?? tipo].filter(Boolean));
  const [icono, color] = m.partes ? DIVIDIDO : categoria ? iconoDeCategoria(categoria) : sacado || destino?.clase === 'ahorro' ? AHORRO : POR_TIPO[m.tipo]?.slice(1) ?? SIN_ICONO;
  const detalle = [m.partes && divisionDe(m), ...resto.reverse(), fuente && `${esAutomatico({ id: m.apartadoId }) ? 'baja' : 'para'} ${fuente.nombre}`, (sacado ? destino : cuenta)?.nombre, esAutomatico(m) && 'anotado solo', sinProcesar(m) && 'sin procesar', m.estado === 'por_revisar' && 'por revisar', m.estado === 'ignorado' && 'ignorado'];
  return { titulo, detalle: detalle.filter(Boolean).join(' · '), icono, color };
}

const sumaDe = (lista, categoria) => lista.reduce((total, { m, monto, categoriaId = m.categoriaId }) => total + (!categoria || categoriaId === categoria ? monto : 0), 0);

export function gastoDelDia(estado, movimientos, categoria) {
  const gastos = movimientos.filter((m) => m.estado !== 'ignorado' && ['gasto', 'abono_mio'].includes(m.tipo));
  if (!estado.config.tasaRef && gastos.some((m) => costoDe(estado.cuentas, m).moneda !== 'CRC')) return null;
  return sumaDe(gastosEn(estado, gastos), categoria);
}

export function ingresoDe(estado, movimientos, categoria) {
  const ingresos = movimientos.filter(({ tipo, estado: cual }) => tipo === 'ingreso' && cual !== 'ignorado');
  if (!estado.config.tasaRef && ingresos.some((m) => costoDe(estado.cuentas, m).moneda !== 'CRC')) return null;
  return sumaDe(ingresosEn(estado, ingresos), categoria);
}

export function resumenDeCorreos(estado, conectada) {
  if (!conectada) {
    return { icono: 'cloud', color: 'naranja', titulo: 'Sin conexión con tu hoja', detalle: 'No se leen correos ni se guarda copia', href: '#ajustes' };
  }
  const faltan = faltanPorRevisar(estado);
  const alDia = estado.correo && !correoAtrasado(estado);
  const aspecto = faltan || !alDia ? { icono: 'tag', color: 'naranja' } : { icono: 'check-circle', color: 'menta' };
  const porRevisar = faltan > 0 && `${faltan} por revisar`;
  if (!estado.correo) {
    return { ...aspecto, titulo: porRevisar || 'Correos sin leer todavía', detalle: porRevisar ? 'Correos sin leer todavía' : 'Toca para leerlos ahora', href: '#revisar' };
  }
  return {
    ...aspecto, titulo: porRevisar || 'Nada por revisar', href: '#revisar',
    detalle: `${alDia ? 'Correos leídos:' : 'Los correos no se leen desde el'} ${momentoLocal(estado.correo)}`,
  };
}

export function filaDeMovimiento(estado, m, cuenta) {
  const { detalle, ...resto } = rotulo(estado, m);
  const conDevolucion = m.tipo === 'gasto' && estado.movimientos.some((otro) => otro.devuelveId === m.id && gastoDevuelto([m], otro));
  return renglon({
    ...resto,
    detalle: conDevolucion ? `${detalle} · con devolución` : detalle,
    href: `#editar/${m.id}`,
    ...loQueMueve(m, cuenta),
  });
}

export const avisosDeQuincena = ({ estado, hoy, momento, guardar }) => quincenasPendientes(estado, hoy).map((dia) => grupo(
  renglon({
    icono: 'calendar-blank', color: 'menta', titulo: '¿Ya entró tu quincena?', detalle: `La del ${fecha(dia)}`,
    ...enAmbas(estado.config.quincena.monto, estado.config.quincena.moneda),
  }),
  accion('Sí, ya entró', () => guardar({ movimientos: [quincenaConfirmada(estado, dia, momento())] }), 'principal')));

export function opcionesDeSaltar({ guardar }, original) {
  const { fijo, apartado } = saltar(original);
  return [
    h('p', { class: 'nota' }, `¿Qué hacemos con esos ${ver(apartado.monto, apartado.moneda)}?`),
    accion('Apartarlos para después', () => guardar({ fijos: [fijo], apartados: [apartado] })),
    accion('Pasarlos a ahorro', () => guardar({ fijos: [fijo], apartados: [usarApartado(apartado, 'ahorro')] })),
    accion('Dejarlos disponibles', () => guardar({ fijos: [fijo] })),
  ];
}

const CADA_ABONO = [['una', 'Una vez'], ['quincena', 'Quincenal'], ['mes', 'Mensual']];
const contar = (cuantos, uno, varios) => cuantos > 0 && `${cuantos} ${cuantos === 1 ? uno : varios}`;
const enMeses = (meses) => [contar(Math.floor(meses / 12), 'año', 'años'), contar(meses % 12, 'mes', 'meses')].filter(Boolean).join(' y ');

function cuandoTermina({ saldo }, solo, con, { extra, moneda, terminaEn }) {
  if (!con.meses) return { titulo: 'Lo pagas completo hoy', detalle: extra > saldo ? `Te bastan ${ver(saldo, moneda)}` : undefined };
  const mes = mesDe(terminaEn(con.meses));
  if (!solo) return { titulo: `Terminas en ${enMeses(con.meses)}`, detalle: `En ${mes}. Solo con la cuota no terminas.` };
  if (solo.meses === con.meses) return { titulo: 'Terminas en el mismo mes', detalle: `En ${mes}` };
  return { titulo: `Terminas ${enMeses(solo.meses - con.meses)} antes`, detalle: `En ${mes}, no en ${mesDe(terminaEn(solo.meses))}` };
}

export function efectoDeAbonar(prestamo, datos) {
  const { extra, cada, moneda } = datos;
  const solo = proyectar(prestamo);
  const con = proyectar(prestamo, extra, cada);
  if (!con) {
    return [{ icono: 'x-circle', color: 'rojo', titulo: 'Así no terminas de pagarlo', detalle: 'La cuota no alcanza para bajar la deuda. Revisa la cuota y el interés.' }];
  }
  const ahorro = solo ? Math.round((solo.intereses - con.intereses) / 100) * 100 : 0;
  return [
    { icono: 'check-circle', color: 'menta', ...cuandoTermina(prestamo, solo, con, datos) },
    con.meses > 0 && solo?.meses > con.meses && { icono: 'calendar-blank', color: 'azul', titulo: 'Cuotas que te faltarían', detalle: `Sin abonar son ${solo.meses}`, valor: String(con.meses) },
    con.meses > 0 && cada === 'una' && { icono: 'coins', color: 'amarillo', titulo: 'Quedarías debiendo', ...enAmbas(prestamo.saldo - extra, moneda) },
    ahorro > 0 && { icono: 'piggy-bank', color: 'verde', titulo: 'Ahorras en intereses', detalle: 'Estimado', ...enAmbas(ahorro, moneda) },
  ].filter(Boolean);
}

export function simulador(prestamo, moneda, terminaEn, nota) {
  const resultado = h('div', { role: 'status' });
  return [
    formulario('Calcular', (datos) => {
      const extra = leerMonto(datos.monto);
      if (!extra) throw new Error('Escribe cuánto abonarías.');
      resultado.replaceChildren(grupo(efectoDeAbonar(prestamo, { extra, cada: datos.cada, moneda, terminaEn }).map(renglon)));
    }, grupo(campo('Abonaría', monto('monto', { required: true, placeholder: '0' }))), segmentos('cada', CADA_ABONO, 'una')),
    resultado,
    h('p', { class: 'nota' }, nota),
  ];
}

const cambioDePrecio = (fijo, posible) => posible && posible.monto !== faltaDe(fijo)
  && `${posible.monto > faltaDe(fijo) ? 'subió' : 'bajó'} ${ver(Math.abs(posible.monto - faltaDe(fijo)), fijo.moneda)}`;

export const loQueLleva = ({ lleva, monto, moneda }) => lleva > 0 && `ya llevas ${ver(lleva, moneda)} de ${ver(monto, moneda)}`;

export function importeDeFijo({ dolar }, fijo) {
  const { monto, moneda, tasa } = comoLoCobran(fijo, dolar, fijo.proximo);
  return enAmbas(monto, moneda, tasa);
}

export const avisosDeFijos = (ctx) => fijosPendientes(fijosAlDia(ctx.estado, ctx.hoy), ctx.estado.movimientos, ctx.hoy).map(({ fijo, posible }) => grupo(
  renglon({
    icono: 'calendar-blank', color: 'azul', titulo: `¿Ya pagaste ${fijo.nombre}?`,
    detalle: [fijo.proximo === ctx.hoy ? 'Vence hoy' : `${fijo.proximo < ctx.hoy ? 'Vencía' : 'Vence'} el ${fecha(fijo.proximo)}`, loQueLleva(fijo), cambioDePrecio(fijo, posible)].filter(Boolean).join(' · '),
    ...importeDeFijo(ctx.estado, fijo),
  }),
  posible && filaDeMovimiento(ctx.estado, posible),
  posible
    ? accion('Sí, fue este', () => ctx.guardar(pagarFijo(ctx.estado, conSuPrecio(fijo, posible), posible)), 'principal')
    : enlace('Sí, anotarlo', `#fijo/${fijo.id}`, 'principal'),
  plegable({ titulo: posible ? 'No fue ese' : 'Esta vez no lo pago' },
    posible && enlace('Anotar otro pago', `#fijo/${fijo.id}`),
    opcionesDeSaltar(ctx, fijo))));

export function preguntaDeFijo({ m, previo }, hoy) {
  const dia = (cobro) => elDia(cobro.fecha.slice(0, 10), hoy);
  return {
    icono: 'calendar-blank', color: 'azul', titulo: `¿Es fijo ${nombreDeRegla(m)}?`, ...enAmbas(m.monto, m.moneda),
    detalle: m.automatico ? `Se cobró solo ${dia(m)}` : `Te cobró ${dia(previo)} y ${dia(m)}`,
  };
}

export function avisoDeFijoNuevo({ estado, hoy, guardar }) {
  const sugerido = fijoSugerido(estado, hoy);
  return sugerido && grupo(
    renglon(preguntaDeFijo(sugerido, hoy)),
    accion('Sí, cada mes', () => guardar(aceptarFijo(estado, sugerido.m)), 'principal'),
    accion('No es fijo', () => guardar(noEsFijo(estado, sugerido.m))),
    h('p', { class: 'nota renglon' }, 'Si es fijo, lo cuento en lo que viene y te aviso si cambia de precio.'));
}
