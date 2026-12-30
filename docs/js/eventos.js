import { gastosEn } from './analisis.js';
import { aCRC } from './dinero.js';
import { sumarDias } from './fechas.js';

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

export const gastadoEn = (estado, id, desde, hasta) => gastosEn(estado, estado.movimientos.filter(({ apartadoId, borrado, fecha }) => (
  apartadoId === id && !borrado && fecha.slice(0, 10) >= desde && fecha.slice(0, 10) <= hasta))).reduce((total, { monto }) => total + monto, 0);

export const fechasPara = ({ apartados }, desde) => apartados.filter(({ fecha, estado, borrado }) => fecha >= desde && estado === 'activo' && !borrado);

export const eventosDe = (estado, hoy) => fechasPara(estado, '')
  .map((evento) => {
    const gastado = gastadoEn(estado, evento.id, '', hoy);
    return { ...evento, gastado, queda: Math.max(0, aCRC(evento.monto, evento.moneda, estado.config.tasaRef) - gastado) };
  })
  .sort((a, b) => a.fecha.localeCompare(b.fecha));

export const eventosPorVenir = (estado, hoy) => eventosDe(estado, hoy).filter(({ fecha, queda }) => fecha >= hoy && queda > 0);
