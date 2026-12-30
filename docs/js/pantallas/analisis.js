import { DEUDAS, deudaEnElTiempo, gastosDe, inicioDe, nombreDeDeuda, porCategoria, porQuincena } from '../analisis.js';
import { diasDePago, sumarDias, sumarMeses } from '../fechas.js';
import { icono } from '../iconos.js';
import { elegirPeriodo } from '../periodos.js';
import { compromisosEsperados, presupuestos } from '../presupuesto.js';
import { patrimonioEnElTiempo } from '../patrimonio.js';
import { categoriasDe } from '../registro.js';
import { cabeceraHoja, cifra, dinero, enLaElegida, enLaOtra, enlace, fecha, grupo, h, monedaElegida, plegable, renglon, subtitulo, total } from '../ui.js';
import { filasDeCuotas } from './categorias.js';
import { conBarra, contraTope, filaDeDeudas, iconoDeCategoria, importe, modoDePeriodo, nombreDePeriodo, rotulo, selectorDePeriodo, tituloDePeriodo } from './comunes.js';

const ANCHO = 320;
const ALTO = 172;
const PLANO = { derecha: 262, arriba: 10, abajo: 144 };
const conComa = (numero) => String(Math.round(numero * 100) / 100).replace('.', ',');
export const corto = (valor) => (valor < 0 ? `−${corto(-valor)}` : valor >= 1e6 ? `${conComa(valor / 1e6)} M` : valor >= 1000 ? `${conComa(valor / 1000)} mil` : conComa(valor));
const suma = (monto) => dinero(monto, monedaElegida());
const PASADO = { quincena: 'la quincena anterior', mes: 'el mes anterior' };

function porciento(parte) {
  const redondo = Math.round(parte * 100);
  return redondo ? `${redondo}\u00a0%` : 'Menos de 1\u00a0%';
}

function svg(etiqueta, props, ...hijos) {
  const nodo = document.createElementNS('http://www.w3.org/2000/svg', etiqueta);
  for (const [nombre, valor] of Object.entries(props)) nodo.setAttribute(nombre, valor);
  nodo.append(...hijos.flat(Infinity));
  return nodo;
}

export function analisis(ctx, pedido, categoriaId, subtipoId) {
  const { estado, hoy, volver, pintar } = ctx;
  const modo = modoDePeriodo();
  const { periodo, previo, siguiente, hasta, anterior } = elegirPeriodo(estado, modo, pedido, hoy);
  if (categoriaId) return detalle(ctx, { modo, periodo, hasta }, categoriaId, subtipoId);

  const cerrado = periodo.hasta < hoy;
  const actual = porCategoria(estado, periodo.desde, hasta);
  const antes = anterior && porCategoria(estado, ...anterior);
  const cambio = antes && actual.total - antes.total;
  const deudas = filaDeDeudas(estado, periodo, hoy, actual);
  const contra = `${cerrado ? '' : 'a esta altura de '}${PASADO[modo]}`.replace('de el', 'del');

  return [
    cabeceraHoja('Análisis', volver, { icono: 'caret-left', texto: 'Volver' }),
    selectorDePeriodo(() => (pedido ? location.replace('#analisis') : pintar())),
    h('div', { class: 'mes' },
      irA(previo, 'caret-left', `${modo === 'mes' ? 'Mes' : 'Quincena'} anterior`),
      tituloDePeriodo(modo, periodo),
      irA(siguiente, 'caret-right', `${modo === 'mes' ? 'Mes' : 'Quincena'} siguiente`)),
    h('div', { class: 'gastado' },
      h('small', null, 'Gastaste'), cifra(actual.total),
      antes && h('small', null, cambio ? `${total(Math.abs(cambio))} ${cambio > 0 ? 'más' : 'menos'} que ${contra}` : `Igual que ${contra}`)),
    modo === 'quincena' && cerrado && enlace('Ver el resumen', `#cierre/${periodo.id}`),
    seccionDePresupuesto(estado, periodo, hoy),
    deudas && grupo(deudas),
    subtitulo('En qué se fue'),
    actual.total > 0
      ? grupo(actual.categorias.map((categoria) => filaDeCategoria(estado, periodo.id, categoria, actual, antes)))
      : h('p', { class: 'nota' }, `No hay gastos anotados en ${modo === 'mes' ? 'este mes' : 'esta quincena'}.`),
    subtitulo('Entra y sale por quincena'),
    graficaDeQuincenas(estado, hasta, hoy),
    subtitulo('Lo que debes'),
    graficaEnElTiempo(deudaEnElTiempo(estado, desdeCuando(estado, hasta, hoy), hasta), hoy, DEUDA),
    seccionDeTotal(estado, hasta, hoy),
  ];
}

function seccionDeTotal(estado, hasta, hoy) {
  const puntos = patrimonioEnElTiempo(estado, desdeCuando(estado, hasta, hoy), hasta);
  const { cuentas, ahorros, aFavor, debo, meDeben } = puntos.at(-1);
  return h('section', { id: 'total' },
    subtitulo('Cuánto tienes en total'),
    graficaEnElTiempo(puntos, hoy, TOTAL),
    grupo(
      renglon({ icono: 'bank', color: 'menta', titulo: 'En tus cuentas', valor: total(cuentas), clase: cuentas < 0 ? 'mal' : '' }),
      renglon({ icono: 'piggy-bank', color: 'verde', titulo: 'Ahorros', valor: total(ahorros) }),
      aFavor > 0 && renglon({ icono: 'credit-card', color: 'azul', titulo: 'A tu favor en tarjetas', valor: total(aFavor) }),
      renglon({ icono: 'coins', color: 'naranja', titulo: 'Lo que debes', valor: `${debo > 0 ? '−' : ''}${total(debo)}` }),
      meDeben > 0 && renglon({ icono: 'users', color: 'gris', titulo: 'Te deben', detalle: 'Aparte: no lo sumo hasta que te paguen', valor: total(meDeben) })),
    (monedaElegida() === 'USD' || estado.cuentas.some(({ moneda }) => moneda === 'USD'))
      && h('p', { class: 'nota' }, `El dólar va al precio de hoy, ${dinero(Math.round(estado.config.tasaRef * 100))}, también en los días de antes.`));
}

const irA = (periodo, nombre, texto) => h('button', {
  type: 'button', class: 'redondo', 'aria-label': texto, disabled: !periodo, onclick: () => location.replace(`#analisis/${periodo.id}`),
}, icono(nombre));

const categoriaDe = ({ categorias }, id) => categoriasDe(categorias).find((categoria) => categoria.id === id);

function nombresDe(estado, categoriaId, subtipoId) {
  if (categoriaId === DEUDAS) return { categoria: 'Cuotas y préstamos', tipo: nombreDeDeuda(estado, subtipoId) };
  const categoria = categoriaDe(estado, categoriaId);
  return {
    categoria: categoria?.nombre ?? 'Sin categoría',
    tipo: categoria?.subtipos.find(({ id }) => id === subtipoId)?.nombre ?? (subtipoId === 'intereses' ? 'Intereses' : 'Sin tipo'),
  };
}

function seccionDePresupuesto(estado, periodo, hoy) {
  const { categorias, queda, fijos } = presupuestos(estado, periodo, hoy);
  const cerrado = periodo.hasta < hoy;
  if (!categorias.length) return enlace('Poner un presupuesto', '#categorias');
  const conTope = categorias.some((suya) => suya.queda !== undefined);
  return [
    subtitulo('Presupuesto', conTope && h('span', { class: queda < 0 ? 'mal' : '' }, queda < 0 ? `Te pasaste por ${total(-queda)}` : `${cerrado ? 'Sobraron' : 'Quedan'} ${total(queda)}`)),
    grupo(categorias.map((suyo) => {
      const [nombre, color] = iconoDeCategoria(categoriaDe(estado, suyo.id));
      const { parte, color: colorDeBarra, detalle, clase } = contraTope(suyo, cerrado);
      const fila = plegable({ icono: nombre, color, titulo: nombresDe(estado, suyo.id).categoria, detalle, clase, valor: total(suyo.gastado) },
        filasDeTipos(estado, periodo, suyo, cerrado), enlace('Cambiar topes', `#categoria/${suyo.id}`));
      conBarra(fila.querySelector('summary'), parte, colorDeBarra);
      return fila;
    })),
    fijos > 0 && h('p', { class: 'nota' }, `Aparte: ${total(fijos)} en pagos fijos sin categoría. No son parte de estos topes.`),
  ];
}

const filasDeTipos = (estado, periodo, { id, tipos }, cerrado) => tipos.length > 0 && grupo(tipos
  .filter(({ tope, gastado }) => tope > 0 || gastado > 0)
  .map((tipo) => {
    const { parte, color, detalle, clase } = contraTope(tipo, cerrado);
    const fila = renglon({
      titulo: nombresDe(estado, id, tipo.id).tipo, detalle, clase, valor: total(tipo.gastado), href: `#analisis/${periodo.id}/${id}/${tipo.id}`,
    });
    return tipo.tope === undefined ? fila : conBarra(fila, parte, color);
  }));

function filaDeCategoria(estado, periodoId, { id, monto, tipos }, { total: gastado, categorias: [{ monto: mayor }] }, antes) {
  const previo = antes?.categorias.find((categoria) => categoria.id === id)?.monto ?? 0;
  const [nombre, color] = iconoDeCategoria(id === DEUDAS ? { id } : categoriaDe(estado, id));
  const cambio = antes && (monto === previo ? 'igual que antes' : `${total(Math.abs(monto - previo))} ${monto > previo ? 'más' : 'menos'}`);
  const fila = plegable({
    icono: nombre, color, titulo: nombresDe(estado, id).categoria, valor: total(monto), detalle: [porciento(monto / gastado), cambio].filter(Boolean).join(' · '),
  }, grupo(tipos.map((tipo) => conBarra(renglon({
    titulo: nombresDe(estado, id, tipo.id).tipo, valor: total(tipo.monto), href: `#analisis/${periodoId}/${id ?? '-'}/${tipo.id ?? '-'}`,
  }), tipo.monto / mayor))));
  conBarra(fila.querySelector('summary'), monto / mayor);
  return fila;
}

export const cuantoFue = ({ m, monto, devuelto, tasa }) => ({ valor: total(monto), otra: m && !devuelto ? importe(m).otra : enLaOtra(monto, 'CRC', tasa) });

function detalle({ estado, hoy, volver }, { modo, periodo, hasta }, categoriaId, subtipoId) {
  const es = (pedido, id) => pedido === undefined || pedido === (id ?? '-');
  const suyos = gastosDe(estado, periodo.desde, hasta).filter((gasto) => es(categoriaId, gasto.categoriaId) && es(subtipoId, gasto.subtipoId)).reverse();
  const { categoria, tipo } = nombresDe(estado, categoriaId, subtipoId);
  const entera = subtipoId === undefined;
  const topes = entera && presupuestos(estado, periodo, hoy).categorias.find(({ id }) => id === categoriaId);
  const porPagar = entera && categoriaId === DEUDAS && periodo.hasta >= hoy ? compromisosEsperados(estado, periodo, hoy).cuotas.filter(({ falta }) => falta > 0) : [];
  return [
    cabeceraHoja(entera || tipo === 'Sin tipo' ? categoria : tipo, volver, { icono: 'caret-left', texto: 'Volver' }),
    h('div', { class: 'gastado' },
      h('small', null, nombreDePeriodo(modo, periodo)), cifra(suyos.reduce((total, { monto }) => total + monto, 0)),
      topes && h('small', { class: topes.queda < 0 ? 'mal' : '' }, contraTope(topes, periodo.hasta < hoy).detalle)),
    topes && filasDeTipos(estado, periodo, topes, periodo.hasta < hoy),
    porPagar.length > 0 && [subtitulo('Falta pagar'), grupo(filasDeCuotas(porPagar, modo, hoy))],
    topes && suyos.length > 0 && subtitulo('Movimientos'),
    porPagar.length > 0 && suyos.length > 0 && subtitulo('Ya pagaste'),
    suyos.length > 0
      ? grupo(suyos.map(({ m, plan, numero, fecha: dia, devuelto, ...gasto }) => renglon({
        ...(m ? { ...rotulo(estado, m), href: `#editar/${m.id}` } : { icono: 'coins', color: 'amarillo', titulo: nombreDeDeuda(estado, plan.id), href: `#tarjeta/${plan.cuentaId}` }),
        detalle: [fecha(dia), plan && `cuota ${numero} de ${plan.plazo}`, m?.fijoId && 'pago fijo', devuelto && `te devolvieron ${total(devuelto)}`, m?.estado === 'por_revisar' && 'por revisar'].filter(Boolean).join(' · '),
        ...cuantoFue({ m, devuelto, ...gasto }),
      })))
      : !porPagar.length && h('p', { class: 'nota' }, 'No hay gastos aquí.'),
    categoriaDe(estado, categoriaId) && enlace('Cambiar categoría y topes', `#categoria/${categoriaId}`),
  ];
}

export function escala(mayor, menor = 0) {
  const caben = mayor > 0 && menor < 0 ? 3 : 2;
  const base = 10 ** Math.floor(Math.log10((mayor - menor) / caben));
  const paso = [1, 2, 2.5, 5, 10, 20, 25, 50].map((n) => n * base).find((n) => Math.ceil(mayor / n) - Math.floor(menor / n) <= caben);
  const piso = Math.floor(menor / paso);
  const cuantas = menor < 0 ? Math.ceil(mayor / paso) - piso : 2;
  const lineas = Array.from({ length: cuantas + 1 }, (_, i) => (piso + i) * paso);
  return { lineas, y: (monto) => PLANO.abajo - ((monto - lineas[0]) / (cuantas * paso)) * (PLANO.abajo - PLANO.arriba) };
}

const rejilla = ({ lineas, y }) => lineas.map((valor) => svg('g', { class: 'guia' },
  svg('line', { x1: 0, x2: PLANO.derecha, y1: y(valor), y2: y(valor) }),
  svg('text', { x: ANCHO, y: y(valor) + 4, 'text-anchor': 'end' }, corto(valor / 100))));

function lienzo(resumen, cuantos, indiceEn, alElegir, ...hijos) {
  const nodo = svg('svg', { viewBox: `0 0 ${ANCHO} ${ALTO}`, class: 'grafica', role: 'img', 'aria-label': resumen }, hijos);
  const leer = ({ clientX }) => {
    const { left, width } = nodo.getBoundingClientRect();
    alElegir(Math.min(cuantos - 1, Math.max(0, indiceEn(((clientX - left) / width) * ANCHO))));
  };
  nodo.addEventListener('pointerdown', leer);
  nodo.addEventListener('pointermove', leer);
  return nodo;
}

const losNumeros = (filas) => plegable({ icono: 'list-bullets', color: 'gris', titulo: 'Ver los números' }, grupo(filas));

function graficaDeQuincenas(estado, hasta, hoy) {
  const { feriados } = estado.config;
  const inicio = inicioDe(estado, hoy);
  const siguiente = diasDePago(sumarDias(hasta, 1), sumarDias(hasta, 31), feriados)[0];
  const fin = [hoy, sumarDias(siguiente, -1)].sort()[0];
  const pagos = diasDePago(sumarMeses(fin, -5, 1), fin, feriados);
  const quincenas = porQuincena(estado, pagos.filter((_, i) => (pagos[i + 1] ?? '9') > inicio).slice(-6)[0], fin)
    .map((q) => ({ ...q, entra: enLaElegida(q.entra), sale: enLaElegida(q.sale) }));

  const titulo = h('small', null);
  const entra = h('strong', null);
  const sale = h('strong', null);
  const fondo = svg('rect', { class: 'elegida', y: 0, height: ALTO, rx: 12 });
  const banda = PLANO.derecha / quincenas.length;
  const elegir = (i) => {
    const q = quincenas[i];
    titulo.textContent = `Del ${fecha(q.desde)} al ${fecha(q.hasta)}`;
    entra.textContent = suma(q.entra);
    sale.textContent = suma(q.sale);
    fondo.setAttribute('x', i * banda);
    fondo.setAttribute('width', banda);
  };
  elegir(quincenas.length - 1);
  const leyenda = h('div', { class: 'lectura' }, titulo,
    h('div', null, h('span', { class: 'clave menta' }), 'Entra', entra), h('div', null, h('span', { class: 'clave morado' }), 'Sale', sale));
  const mayor = Math.max(...quincenas.flatMap((q) => [q.entra, q.sale]));
  if (quincenas.length < 2 || !mayor) return h('div', { class: 'grupo panel' }, leyenda, h('p', { class: 'nota' }, 'Con la próxima quincena vas a poder compararlas.'));

  const { lineas, y } = escala(mayor);
  const ancho = Math.min(18, (banda - 10) / 2);
  const columna = (i, lado, monto, color) => {
    const x = i * banda + banda / 2 + (lado ? 1 : -1 - ancho);
    const alto = PLANO.abajo - y(monto);
    const r = Math.min(4, alto);
    return monto > 0 ? [svg('path', {
      class: color, d: `M${x} ${PLANO.abajo}v${r - alto}q0 ${-r} ${r} ${-r}h${ancho - 2 * r}q${r} 0 ${r} ${r}v${alto - r}z`,
    })] : [];
  };
  return h('div', { class: 'grupo panel' }, leyenda,
    lienzo(`Lo que entra y sale en ${quincenas.length} quincenas`, quincenas.length, (x) => Math.floor(x / banda), elegir,
      fondo, rejilla({ lineas, y }),
      quincenas.flatMap((q, i) => [...columna(i, 0, q.entra, 'menta'), ...columna(i, 1, q.sale, 'morado'),
        svg('text', { x: (i + 0.5) * banda, y: ALTO - 8, 'text-anchor': 'middle' }, fecha(q.desde))])),
    losNumeros(quincenas.toReversed().map((q) => renglon({
      titulo: `Del ${fecha(q.desde)} al ${fecha(q.hasta)}`, detalle: `Entra ${suma(q.entra)} · sale ${suma(q.sale)}`,
    }))));
}

const DEUDA = { nombre: 'Debes', color: 'naranja', resumen: 'Lo que debes', vacio: 'No debes nada.' };
const TOTAL = { nombre: 'Tienes', color: 'menta', resumen: 'Cuánto tienes en total', vacio: 'Todavía no hay nada que sumar.' };

const desdeCuando = (estado, hasta, hoy) => [inicioDe(estado, hoy), sumarMeses(hasta, -12, Number(hasta.slice(8)))].sort()[1];

function graficaEnElTiempo(enColones, hoy, { nombre, color, resumen, vacio }) {
  const puntos = enColones.map((punto) => ({ ...punto, monto: enLaElegida(punto.monto) }));
  const [desde, hasta] = [puntos[0].fecha, puntos.at(-1).fecha];
  const monto = h('strong', null);
  const titulo = h('small', null);
  const lectura = h('div', { class: 'lectura' }, titulo, h('div', null, nombre, monto));
  const instante = (dia) => Date.parse(`${dia}T00:00Z`);
  const duracion = instante(hasta) - instante(desde) || 1;
  const lugares = puntos.map((punto) => 6 + ((instante(punto.fecha) - instante(desde)) / duracion) * (PLANO.derecha - 12));
  const valores = puntos.map((punto) => punto.monto);
  const hay = valores.some(Boolean);
  const { lineas, y } = escala(hay ? Math.max(0, ...valores) : 1, Math.min(0, ...valores));
  const guia = svg('line', { class: 'cursor', y1: PLANO.arriba, y2: PLANO.abajo });
  const bola = svg('circle', { class: `bola ${color}`, r: 5 });
  const elegir = (i) => {
    titulo.textContent = puntos[i].fecha === hoy ? 'Hoy' : `El ${fecha(puntos[i].fecha)}`;
    monto.textContent = suma(puntos[i].monto);
    for (const lado of ['x1', 'x2']) guia.setAttribute(lado, lugares[i]);
    bola.setAttribute('cx', lugares[i]);
    bola.setAttribute('cy', y(puntos[i].monto));
  };
  elegir(puntos.length - 1);
  if (puntos.length < 2 || !hay) return h('div', { class: 'grupo panel' }, lectura, h('p', { class: 'nota' }, hay ? 'En unos días vas a ver aquí si sube o baja.' : vacio));

  const linea = puntos.map((punto, i) => `${lugares[i]} ${y(punto.monto)}`).join('L');
  const masCercano = (x) => lugares.reduce((mejor, lugar, i) => (Math.abs(lugar - x) < Math.abs(lugares[mejor] - x) ? i : mejor), 0);
  return h('div', { class: 'grupo panel' }, lectura,
    lienzo(`${resumen}, del ${fecha(desde)} al ${fecha(hasta)}`, puntos.length, masCercano, elegir,
      rejilla({ lineas, y }), svg('path', { class: `relleno ${color}`, d: `M${lugares[0]} ${y(0)}L${linea}L${lugares.at(-1)} ${y(0)}z` }),
      svg('path', { class: `linea ${color}`, d: `M${linea}` }), guia, bola,
      svg('text', { x: 0, y: ALTO - 8 }, fecha(desde)), svg('text', { x: PLANO.derecha, y: ALTO - 8, 'text-anchor': 'end' }, hasta === hoy ? 'hoy' : fecha(hasta))),
    losNumeros(puntos.toReversed().map((punto) => renglon({ titulo: fecha(punto.fecha), valor: suma(punto.monto) }))));
}
