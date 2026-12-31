import { gastosEn } from './analisis.js';
import { avanzar, categoriaDeFijo, comoLoCobran, enOrden } from './deudas.js';
import { aCRC, convertir } from './dinero.js';
import { sumarDias } from './fechas.js';
import { idAutomatico, partesDe, saleDe } from './movimientos.js';

export const DIAS_ANTES = 30;

const JUEVES = 4;
const DOMINGO = 0;

function elNumero(cual, diaDeLaSemana, mes) {
  const primero = new Date(`${mes}-01T00:00Z`).getUTCDay();
  return sumarDias(`${mes}-01`, ((diaDeLaSemana - primero + 7) % 7) + 7 * (cual - 1));
}

function pascua(anio) {
  const siglo = Math.floor(anio / 100);
  const ciclo = anio % 19;
  const luna = (siglo - Math.floor(siglo / 4) - Math.floor((8 * siglo + 13) / 25) + 19 * ciclo + 15) % 30;
  const llena = luna - (luna > 28 || (luna === 28 && ciclo > 10) ? 1 : 0);
  const domingo = (anio + Math.floor(anio / 4) + llena + 2 - siglo + Math.floor(siglo / 4)) % 7;
  return sumarDias(`${anio}-03-28`, llena - domingo);
}

const CONOCIDAS = {
  'san-valentin': ['San Valentín', (anio) => `${anio}-02-14`],
  'semana-santa': ['Semana Santa', (anio) => sumarDias(pascua(Number(anio)), -3)],
  'dia-del-padre': ['Día del Padre', (anio) => elNumero(3, DOMINGO, `${anio}-06`)],
  'dia-de-la-madre': ['Día de la Madre', (anio) => `${anio}-08-15`],
  'black-friday': ['Black Friday', (anio) => sumarDias(elNumero(4, JUEVES, `${anio}-11`), 1)],
  navidad: ['Navidad', (anio) => `${anio}-12-24`],
  'fin-de-anio': ['Fin de año', (anio) => `${anio}-12-31`],
};

export function fechaConocida(id = '') {
  const [, cual, anio] = /^(.+)-(\d{4})$/.exec(id) ?? [];
  if (!Object.hasOwn(CONOCIDAS, cual)) return undefined;
  const [nombre, cuando] = CONOCIDAS[cual];
  return { id, nombre, fecha: cuando(anio) };
}

export const fechasSugeridas = ({ apartados }, hoy) => Object.keys(CONOCIDAS).map((cual) => fechaConocida(`${cual}-${hoy.slice(0, 4)}`))
  .filter(({ id, fecha }) => fecha > hoy && sumarDias(fecha, -DIAS_ANTES) <= hoy && !apartados.some((suya) => suya.id === id));

export const noGastaEn = ({ id, nombre, fecha }) => ({ id, nombre, fecha, monto: 0, moneda: 'CRC', estado: 'liberado' });

const sumar = (lista) => lista.reduce((total, { monto }) => total + monto, 0);

function salidoDe(estado, suyo, desde, hasta) {
  const movimientos = estado.movimientos.filter((m) => !m.borrado && m.fecha.slice(0, 10) >= desde && m.fecha.slice(0, 10) <= hasta && partesDe(m).some(suyo));
  return movimientos.length ? gastosEn(estado, movimientos).filter(({ m }) => suyo(m)) : [];
}

export const comprasDe = (estado, id, desde, hasta) => salidoDe(estado, ({ apartadoId }) => apartadoId === id, desde, hasta);

export const gastadoEn = (estado, id, desde, hasta) => sumar(comprasDe(estado, id, desde, hasta));

export const fechasPara = ({ apartados }, desde) => apartados.filter(({ fecha, estado, borrado }) => fecha >= desde && estado === 'activo' && !borrado);

export const eventosDe = (estado, hoy) => fechasPara(estado, '')
  .map((evento) => {
    const gastado = gastadoEn(estado, evento.id, '', hoy);
    return { ...evento, gastado, queda: Math.max(0, aCRC(evento.monto, evento.moneda, estado.config.tasaRef) - gastado) };
  })
  .sort((a, b) => a.fecha.localeCompare(b.fecha));

export const eventosPorVenir = (estado, hoy) => eventosDe(estado, hoy).filter(({ fecha, queda }) => fecha >= hoy && queda > 0);

function sigueVigente(fijo, apartadoId) {
  const [antes, toca] = [avanzar(fijo, -1), fijo].map(({ proximo }) => Date.parse(proximo));
  return Date.parse(apartadoId.slice(-10)) > (antes + toca) / 2;
}

export const rebajasDe = (estado, fijo, hoy) => salidoDe(estado, (m) => saleDe(fijo, m) && sigueVigente(fijo, m.apartadoId), '', hoy);

export function alDia(estado, fijo, hoy) {
  const rebajas = rebajasDe(estado, fijo, hoy);
  if (!rebajas.length) return fijo;
  let lleva = convertir(sumar(rebajas), 'CRC', fijo.moneda, estado.config.tasaRef);
  let actual = fijo;
  while (fijo.monto > 0 && lleva >= fijo.monto) {
    lleva -= fijo.monto;
    actual = avanzar(actual);
  }
  return lleva > 0 ? { ...actual, lleva } : actual;
}

export const fijosAlDia = (estado, hoy) => (estado.fijos ?? []).map((fijo) => alDia(estado, fijo, hoy));

export function fuentesDe(estado, hoy, { desde = hoy, suya } = {}) {
  const fechas = eventosDe(estado, hoy).filter(({ id, fecha }) => id === suya || fecha >= desde)
    .map(({ id, nombre, fecha, queda }) => ({ id, nombre, fecha, monto: queda, moneda: 'CRC' }));
  const pagos = enOrden(estado.fijos).flatMap((fijo) => {
    const { nombre, moneda, automatico, destinoId } = fijo;
    const esSuya = saleDe(fijo, { apartadoId: suya });
    if ((automatico || destinoId) && !esSuya) return [];
    const vigente = esSuya && sigueVigente(fijo, suya);
    const actual = alDia(estado, fijo, hoy);
    return [
      ...(esSuya && !vigente ? [{ id: suya, nombre, fecha: suya.slice(-10), monto: 0, moneda }] : []),
      { id: vigente ? suya : idAutomatico(actual), nombre, fecha: actual.proximo, ...comoLoCobran(actual, estado.dolar, actual.proximo), fijo: actual },
    ];
  });
  return [...fechas, ...pagos];
}

export const deDonde = ({ apartados = [], fijos = [] }, id) => (id
  ? fechasPara({ apartados }, '').find((evento) => evento.id === id) ?? fijos.find((fijo) => saleDe(fijo, { apartadoId: id })) : undefined);

export function fuenteDeCategoria({ movimientos }, fuentes, elegida) {
  const suyas = fuentes.filter(({ fijo }) => {
    const { categoriaId, subtipoId } = fijo ? categoriaDeFijo(fijo, movimientos) : {};
    return categoriaId && categoriaId === elegida.categoriaId && (!subtipoId || subtipoId === elegida.subtipoId);
  });
  return suyas.length === 1 ? suyas[0].id : '';
}
