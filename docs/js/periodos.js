import { inicioDe } from './analisis.js';
import { diasDePago, sumarDias, sumarMeses } from './fechas.js';

const abreMes = ({ desde }) => Number(desde.slice(8)) > 15;
const diasEntre = (desde, hasta) => (Date.parse(hasta) - Date.parse(desde)) / 86400000;

export function periodosDe(estado, modo, hoy) {
  const inicio = inicioDe(estado, hoy);
  const pagos = diasDePago(sumarMeses(inicio, -2, 1), sumarMeses(hoy, 2, 1), estado.config.feriados);
  const quincenas = pagos.slice(1).map((pago, i) => ({ desde: pagos[i], hasta: sumarDias(pago, -1) }));
  const grupos = [];
  for (const quincena of quincenas) {
    if (modo === 'mes' && !abreMes(quincena)) grupos.at(-1)?.push(quincena);
    else grupos.push([quincena]);
  }
  return grupos.map((suyas) => ({ id: suyas[0].desde, desde: suyas[0].desde, hasta: suyas.at(-1).hasta, quincenas: suyas }))
    .filter(({ desde, hasta }) => hasta >= inicio && desde <= hoy);
}

export function elegirPeriodo(estado, modo, pedido, hoy) {
  const lista = periodosDe(estado, modo, hoy);
  const pedida = lista.findIndex(({ id }) => id === pedido);
  const lugar = pedida < 0 ? lista.length - 1 : pedida;
  const periodo = lista[lugar];
  const previo = lista[lugar - 1];
  const enCurso = periodo.hasta > hoy;
  const mismoDia = previo && sumarDias(previo.desde, diasEntre(periodo.desde, hoy));
  const completo = previo && inicioDe(estado, hoy) <= previo.desde;
  return {
    periodo, previo, siguiente: lista[lugar + 1], hasta: enCurso ? hoy : periodo.hasta,
    anterior: completo ? [previo.desde, enCurso && mismoDia < previo.hasta ? mismoDia : previo.hasta] : null,
  };
}
