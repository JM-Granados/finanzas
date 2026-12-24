import { deudaEnElTiempo, gastosDe, inicioDe, porCategoria, porQuincena } from '../analisis.js';
import { diasDePago, sumarDias, sumarMeses } from '../fechas.js';
import { icono } from '../iconos.js';
import { elegirPeriodo } from '../periodos.js';
import { presupuestos } from '../presupuesto.js';
import { categoriasDe } from '../registro.js';
import { cabeceraHoja, cifra, dinero, enlace, fecha, grupo, h, plegable, renglon, segmentos, subtitulo } from '../ui.js';
import { conBarra, contraTope, iconoDeCategoria, modoDePeriodo, rangoDe, rotulo } from './comunes.js';

const ANCHO = 320;
const ALTO = 172;
const PLANO = { derecha: 272, arriba: 10, abajo: 144 };
const conComa = (numero) => String(Math.round(numero * 100) / 100).replace('.', ',');
const corto = (colones) => (colones >= 1e6 ? `${conComa(colones / 1e6)} M` : colones >= 1000 ? `${conComa(colones / 1000)} mil` : conComa(colones));
const MODOS = [['quincena', 'Quincena'], ['mes', 'Mes']];
const PASADO = { quincena: 'la quincena anterior', mes: 'el mes anterior' };

function nombreDe(modo, periodo) {
  if (modo === 'quincena') return rangoDe(periodo);
  const nombre = new Intl.DateTimeFormat('es-CR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${periodo.hasta}T00:00Z`));
  return `${nombre[0].toUpperCase()}${nombre.slice(1)} ${periodo.hasta.slice(0, 4)}`;
}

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
  const contra = `${cerrado ? '' : 'a esta altura de '}${PASADO[modo]}`.replace('de el', 'del');

  return [
    cabeceraHoja('Análisis', volver, { icono: 'caret-left', texto: 'Volver' }),
    h('div', {
      onchange: ({ target }) => {
        localStorage.setItem('periodo', target.value);
        if (pedido) location.replace('#analisis');
        else pintar();
      },
    }, segmentos('periodo', MODOS, modo)),
    h('div', { class: 'mes' },
      irA(previo, 'caret-left', `${modo === 'mes' ? 'Mes' : 'Quincena'} anterior`),
      h('strong', null, nombreDe(modo, periodo), modo === 'mes' && h('small', null, rangoDe(periodo))),
      irA(siguiente, 'caret-right', `${modo === 'mes' ? 'Mes' : 'Quincena'} siguiente`)),
    h('div', { class: 'gastado' },
      h('small', null, 'Gastaste'), cifra(actual.total),
      antes && h('small', null, cambio ? `${dinero(Math.abs(cambio))} ${cambio > 0 ? 'más' : 'menos'} que ${contra}` : `Igual que ${contra}`)),
    seccionDePresupuesto(estado, periodo, hoy),
    subtitulo('En qué se fue'),
    actual.total > 0
      ? grupo(actual.categorias.map((categoria) => filaDeCategoria(estado, periodo.id, categoria, actual, antes)))
      : h('p', { class: 'nota' }, `No hay gastos anotados en ${modo === 'mes' ? 'este mes' : 'esta quincena'}.`),
    subtitulo('Entra y sale por quincena'),
    graficaDeQuincenas(estado, hasta, hoy),
    subtitulo('Lo que debes'),
    graficaDeDeuda(estado, hasta, hoy),
  ];
}

const irA = (periodo, nombre, texto) => h('button', {
  type: 'button', class: 'redondo', 'aria-label': texto, disabled: !periodo, onclick: () => location.replace(`#analisis/${periodo.id}`),
}, icono(nombre));

const categoriaDe = ({ categorias }, id) => categoriasDe(categorias).find((categoria) => categoria.id === id);

function nombresDe(estado, categoriaId, subtipoId) {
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
  return [
    subtitulo('Presupuesto', h('span', { class: queda < 0 ? 'mal' : '' }, queda < 0 ? `Te pasaste por ${dinero(-queda)}` : `${cerrado ? 'Sobraron' : 'Quedan'} ${dinero(queda)}`)),
    grupo(categorias.map((suyo) => {
      const [nombre, color] = iconoDeCategoria(categoriaDe(estado, suyo.id));
      const { parte, color: colorDeBarra, detalle, clase } = contraTope(suyo, cerrado);
      const fila = plegable({ icono: nombre, color, titulo: nombresDe(estado, suyo.id).categoria, detalle, clase, valor: dinero(suyo.gastado) },
        filasDeTipos(estado, periodo, suyo, cerrado), enlace('Cambiar topes', `#categoria/${suyo.id}`));
      conBarra(fila.querySelector('summary'), parte, colorDeBarra);
      return fila;
    })),
    fijos > 0 && h('p', { class: 'nota' }, `Además pagaste ${dinero(fijos)} en pagos fijos. No gastan presupuesto.`),
  ];
}

const filasDeTipos = (estado, periodo, { id, tipos }, cerrado) => tipos.length > 0 && grupo(tipos
  .filter(({ tope, gastado }) => tope !== undefined || gastado > 0)
  .map((tipo) => {
    const { parte, color, detalle, clase } = contraTope(tipo, cerrado);
    const fila = renglon({
      titulo: nombresDe(estado, id, tipo.id).tipo, detalle, clase, valor: dinero(tipo.gastado), href: `#analisis/${periodo.id}/${id}/${tipo.id}`,
    });
    return tipo.tope === undefined ? fila : conBarra(fila, parte, color);
  }));

function filaDeCategoria(estado, periodoId, { id, monto, tipos }, { total, categorias: [{ monto: mayor }] }, antes) {
  const previo = antes?.categorias.find((categoria) => categoria.id === id)?.monto ?? 0;
  const [nombre, color] = iconoDeCategoria(categoriaDe(estado, id));
  const cambio = antes && (monto === previo ? 'igual que antes' : `${dinero(Math.abs(monto - previo))} ${monto > previo ? 'más' : 'menos'}`);
  const fila = plegable({
    icono: nombre, color, titulo: nombresDe(estado, id).categoria, valor: dinero(monto), detalle: [porciento(monto / total), cambio].filter(Boolean).join(' · '),
  }, grupo(tipos.map((tipo) => conBarra(renglon({
    titulo: nombresDe(estado, id, tipo.id).tipo, valor: dinero(tipo.monto), href: `#analisis/${periodoId}/${id ?? '-'}/${tipo.id ?? '-'}`,
  }), tipo.monto / mayor))));
  conBarra(fila.querySelector('summary'), monto / mayor);
  return fila;
}

function detalle({ estado, hoy, volver }, { modo, periodo, hasta }, categoriaId, subtipoId) {
  const es = (pedido, id) => pedido === undefined || pedido === (id ?? '-');
  const suyos = gastosDe(estado, periodo.desde, hasta).filter((gasto) => es(categoriaId, gasto.categoriaId) && es(subtipoId, gasto.subtipoId)).reverse();
  const { categoria, tipo } = nombresDe(estado, categoriaId, subtipoId);
  const topes = subtipoId === undefined && presupuestos(estado, periodo, hoy).categorias.find(({ id }) => id === categoriaId);
  return [
    cabeceraHoja(tipo === 'Sin tipo' ? categoria : tipo, volver, { icono: 'caret-left', texto: 'Volver' }),
    h('div', { class: 'gastado' },
      h('small', null, nombreDe(modo, periodo)), cifra(suyos.reduce((total, { monto }) => total + monto, 0)),
      topes && h('small', { class: topes.queda < 0 ? 'mal' : '' }, contraTope(topes, periodo.hasta < hoy).detalle)),
    topes && filasDeTipos(estado, periodo, topes, periodo.hasta < hoy),
    topes && suyos.length > 0 && subtitulo('Movimientos'),
    suyos.length > 0
      ? grupo(suyos.map(({ m, plan, fecha: dia, monto }) => renglon({
        ...(m ? { ...rotulo(estado, m), href: `#editar/${m.id}` } : { icono: 'coins', color: 'amarillo', titulo: plan.comercio || 'Compra a cuotas' }),
        detalle: [fecha(dia), plan && `cuota de ${dinero(plan.total, plan.moneda)}`, m?.fijoId && 'pago fijo', m?.estado === 'por_revisar' && 'por revisar'].filter(Boolean).join(' · '),
        valor: dinero(monto),
      })))
      : h('p', { class: 'nota' }, 'No hay gastos aquí.'),
    categoriaDe(estado, categoriaId) && enlace('Cambiar categoría y topes', `#categoria/${categoriaId}`),
  ];
}

function escala(mayor) {
  const base = 10 ** Math.floor(Math.log10(mayor / 2));
  const paso = [1, 2, 2.5, 5, 10].map((n) => n * base).find((n) => n * 2 >= mayor);
  return { tope: paso * 2, y: (monto) => PLANO.abajo - (monto / (paso * 2)) * (PLANO.abajo - PLANO.arriba) };
}

const rejilla = ({ tope, y }) => [0, tope / 2, tope].map((valor) => svg('g', { class: 'guia' },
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
  const quincenas = porQuincena(estado, pagos.filter((_, i) => (pagos[i + 1] ?? '9') > inicio).slice(-6)[0], fin);

  const titulo = h('small', null);
  const entra = h('strong', null);
  const sale = h('strong', null);
  const fondo = svg('rect', { class: 'elegida', y: 0, height: ALTO, rx: 12 });
  const banda = PLANO.derecha / quincenas.length;
  const elegir = (i) => {
    const q = quincenas[i];
    titulo.textContent = `Del ${fecha(q.desde)} al ${fecha(q.hasta)}`;
    entra.textContent = dinero(q.entra);
    sale.textContent = dinero(q.sale);
    fondo.setAttribute('x', i * banda);
    fondo.setAttribute('width', banda);
  };
  elegir(quincenas.length - 1);
  const leyenda = h('div', { class: 'lectura' }, titulo,
    h('div', null, h('span', { class: 'clave menta' }), 'Entra', entra), h('div', null, h('span', { class: 'clave morado' }), 'Sale', sale));
  const mayor = Math.max(...quincenas.flatMap((q) => [q.entra, q.sale]));
  if (quincenas.length < 2 || !mayor) return h('div', { class: 'grupo panel' }, leyenda, h('p', { class: 'nota' }, 'Con la próxima quincena vas a poder compararlas.'));

  const { tope, y } = escala(mayor);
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
      fondo, rejilla({ tope, y }),
      quincenas.flatMap((q, i) => [...columna(i, 0, q.entra, 'menta'), ...columna(i, 1, q.sale, 'morado'),
        svg('text', { x: (i + 0.5) * banda, y: ALTO - 8, 'text-anchor': 'middle' }, fecha(q.desde))])),
    losNumeros(quincenas.toReversed().map((q) => renglon({
      titulo: `Del ${fecha(q.desde)} al ${fecha(q.hasta)}`, detalle: `Entra ${dinero(q.entra)} · sale ${dinero(q.sale)}`,
    }))));
}

function graficaDeDeuda(estado, hasta, hoy) {
  const desde = [inicioDe(estado, hoy), sumarMeses(hasta, -12, Number(hasta.slice(8)))].sort()[1];
  const puntos = deudaEnElTiempo(estado, desde, hasta);
  const monto = h('strong', null);
  const titulo = h('small', null);
  const lectura = h('div', { class: 'lectura' }, titulo, h('div', null, 'Debes', monto));
  const instante = (dia) => Date.parse(`${dia}T00:00Z`);
  const total = instante(hasta) - instante(desde) || 1;
  const lugares = puntos.map((punto) => 6 + ((instante(punto.fecha) - instante(desde)) / total) * (PLANO.derecha - 12));
  const mayor = Math.max(...puntos.map((punto) => punto.monto));
  const { tope, y } = escala(mayor || 1);
  const guia = svg('line', { class: 'cursor', y1: PLANO.arriba, y2: PLANO.abajo });
  const bola = svg('circle', { class: 'bola naranja', r: 5 });
  const elegir = (i) => {
    titulo.textContent = puntos[i].fecha === hoy ? 'Hoy' : `El ${fecha(puntos[i].fecha)}`;
    monto.textContent = dinero(puntos[i].monto);
    for (const lado of ['x1', 'x2']) guia.setAttribute(lado, lugares[i]);
    bola.setAttribute('cx', lugares[i]);
    bola.setAttribute('cy', y(puntos[i].monto));
  };
  elegir(puntos.length - 1);
  if (puntos.length < 2 || !mayor) return h('div', { class: 'grupo panel' }, lectura, h('p', { class: 'nota' }, mayor ? 'En unos días vas a ver aquí si sube o baja.' : 'No debes nada.'));

  const linea = puntos.map((punto, i) => `${lugares[i]} ${y(punto.monto)}`).join('L');
  const masCercano = (x) => lugares.reduce((mejor, lugar, i) => (Math.abs(lugar - x) < Math.abs(lugares[mejor] - x) ? i : mejor), 0);
  return h('div', { class: 'grupo panel' }, lectura,
    lienzo(`Lo que debes, del ${fecha(desde)} al ${fecha(hasta)}`, puntos.length, masCercano, elegir,
      rejilla({ tope, y }), svg('path', { class: 'relleno naranja', d: `M${lugares[0]} ${PLANO.abajo}L${linea}L${lugares.at(-1)} ${PLANO.abajo}z` }),
      svg('path', { class: 'linea naranja', d: `M${linea}` }), guia, bola,
      svg('text', { x: 0, y: ALTO - 8 }, fecha(desde)), svg('text', { x: PLANO.derecha, y: ALTO - 8, 'text-anchor': 'end' }, hasta === hoy ? 'hoy' : fecha(hasta))),
    losNumeros(puntos.toReversed().map((punto) => renglon({ titulo: fecha(punto.fecha), valor: dinero(punto.monto) }))));
}
