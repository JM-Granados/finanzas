import { corteDe, diasDePago, sumarDias, sumarMeses } from './fechas.js';
import { saldoBanco } from './motor.js';
import { cambiosDe, entra } from './movimientos.js';
import { corteDeMovimiento, procesada, resumenTarjeta, sinProcesar } from './tarjeta.js';

const SIEMPRE = '9999-12-31';
const CERCA = 5;
const UN_MES = 31;
const CARGOS = { intereses: 'Intereses', comisiones: 'Comisión', seguro: 'Seguro' };

const comercioDe = ({ comercio, descripcion }) => comercio ?? descripcion;
const diasEntre = (desde, { fecha }) => (Date.parse(fecha.slice(0, 10)) - Date.parse(desde)) / 86400000;

const repetidos = (cambios) => cambios.toSorted((a, b) => a.m.fecha.localeCompare(b.m.fecha)).filter((cambio, i, ordenados) => ordenados.slice(0, i)
  .some((previo) => previo.monto === cambio.monto && previo.signo === cambio.signo && previo.moneda === cambio.moneda && comercioDe(previo.m) === comercioDe(cambio.m)
    && Date.parse(cambio.m.fecha) - Date.parse(previo.m.fecha) <= 86400000));

export function quincenasPendientes({ cuentas, movimientos, config }, hoy) {
  const { quincena, feriados = [] } = config;
  const cuenta = cuentas.find(({ id }) => id === quincena?.cuentaId);
  if (!cuenta) return [];
  const confirmadas = new Set(movimientos.filter(({ estado, borrado }) => !borrado && estado !== 'ignorado').map((m) => m.quincena));
  return diasDePago(sumarDias(cuenta.fechaInicial.slice(0, 10), 1), hoy, feriados).filter((fecha) => !confirmadas.has(fecha));
}

export function cuadrar({ estado, cuentaId, saldoReal, hoy }) {
  const cuenta = estado.cuentas.find(({ id }) => id === cuentaId);
  const diferencia = saldoReal - saldoBanco(cuenta, estado.movimientos, hoy);
  if (!diferencia) return { diferencia, pistas: [] };

  const cambios = cambiosDe(cuenta, estado.movimientos, hoy);
  const explica = ({ signo, monto }) => -signo * monto === diferencia;
  const pistas = cambios
    .filter((cambio) => cambio.m.estado === 'por_revisar' && explica(cambio))
    .map(({ m }) => ({ tipo: 'por_revisar', movimientoId: m.id, texto: 'Un movimiento por revisar tiene justo esa diferencia.' }));

  for (const { m } of repetidos(cambios).filter(explica)) pistas.push({ tipo: 'duplicado', movimientoId: m.id, texto: 'Puede estar repetido.' });

  const { quincena } = estado.config;
  if (quincena?.cuentaId === cuentaId && quincena.moneda === cuenta.moneda && quincena.monto === diferencia
    && quincenasPendientes(estado, hoy).length) {
    pistas.push({ tipo: 'quincena', texto: 'Parece la quincena que todavía no confirmas.' });
  }

  const tarjetas = estado.cuentas.filter(({ clase }) => clase === 'credito');
  const pendientes = tarjetas.flatMap((tarjeta) => resumenTarjeta({
    cuenta: tarjeta, movimientos: estado.movimientos, planes: estado.planes, hoy, tasa: estado.config.tasaRef, dolar: estado.dolar,
  }).cortes.map(({ pendiente }) => pendiente[cuenta.moneda]));
  if (pendientes.includes(-diferencia)) {
    pistas.push({ tipo: 'pago_tarjeta', texto: 'Parece un pago de tarjeta sin registrar.' });
  }
  return { diferencia, pistas };
}

export function cortesCerrados({ diaCorte, fechaInicial }, hoy) {
  const abierto = corteDe(hoy, diaCorte);
  return [1, 2, 3].map((n) => sumarMeses(abierto, -n, diaCorte)).filter((corte) => corte >= fechaInicial.slice(0, 10));
}

export function tocaCuadrar(cuenta, hoy) {
  if (cuenta.terminado) return undefined;
  const [ultimo] = cortesCerrados(cuenta, hoy);
  return ultimo > (cuenta.cuadrado ?? '') ? ultimo : undefined;
}

const enSuCorte = (m, cuenta, corte) => !sinProcesar(m) && (m.corte ? corteDeMovimiento(m, cuenta) : m.fecha.slice(0, 10)) <= corte;

export function cuadrarCorte({ estado, cuentaId, corte, banco }) {
  const cuenta = estado.cuentas.find(({ id }) => id === cuentaId);
  const { cortes } = resumenTarjeta({ cuenta, movimientos: estado.movimientos.filter((m) => enSuCorte(m, cuenta, corte)), planes: estado.planes, hoy: SIEMPRE, dolar: estado.dolar });
  return Object.keys(banco).map((moneda) => {
    const app = cortes.filter((otro) => otro.corte <= corte).reduce((total, { pendiente }) => total + pendiente[moneda], 0);
    const diferencia = banco[moneda] - app;
    return { moneda, app, banco: banco[moneda], diferencia, pistas: diferencia ? pistasDeCorte(estado, cuenta, corte, { moneda, diferencia }) : [] };
  });
}

function pistasDeCorte({ movimientos }, cuenta, corte, { moneda, diferencia }) {
  const cobraDeMas = diferencia > 0;
  const falta = Math.abs(diferencia);
  const suya = ({ cuentaId, estado, ultimos4 }) => (estado === 'ignorado' ? cuentaId === cuenta.id || (!cuentaId && cuenta.ultimos4?.includes(ultimos4)) : !cuentaId);
  const sinContar = movimientos.filter((m) => suya(m) && m.tipo !== 'traslado' && m.monto === falta && m.moneda === moneda && entra(m) !== cobraDeMas
    && diasEntre(corte, m) <= 0 && diasEntre(corte, m) > -UN_MES);

  const cambios = cambiosDe(cuenta, movimientos, SIEMPRE).filter(({ m, ...cambio }) => !m.planId && cambio.monto === falta && cambio.moneda === moneda);
  const estaDentro = ({ m, signo }) => (signo < 0 ? !sinProcesar(m) && corteDeMovimiento(m, cuenta) <= corte : enSuCorte(m, cuenta, corte));
  const pudoEntrar = ({ m }) => (sinProcesar(m) ? diasEntre(corte, m) <= 0 : Math.abs(diasEntre(corte, m)) <= CERCA);
  const mover = cambios.filter((cambio) => pudoEntrar(cambio) && (estaDentro(cambio) === (cambio.signo > 0)) === cobraDeMas)
    .map((cambio) => ({ tipo: 'mover', m: cambio.m, cambio: { ...procesada(cambio.m), corte: estaDentro(cambio) ? sumarMeses(corte, 1, cuenta.diaCorte) : corte } }));
  const dobles = cobraDeMas ? [] : repetidos(cambios.filter((cambio) => cambio.signo < 0 && estaDentro(cambio) && diasEntre(corte, cambio.m) > -UN_MES));

  const vistas = new Set(mover.map(({ m }) => m));
  return [
    ...sinContar.map((m) => ({ tipo: 'sin_contar', m })), ...mover,
    ...dobles.filter(({ m }) => !vistas.has(m)).map(({ m }) => ({ tipo: 'repetido', m })),
  ];
}

const enElCorte = (cuenta, corte, datos) => ({ cuentaId: cuenta.id, fecha: `${corte}T23:59`, corte, estado: 'ok', origen: 'manual', ...datos });

export function cargoDeCorte(cuenta, corte, { monto, moneda, cual }) {
  if (!(monto > 0)) throw new Error('Escribe un monto mayor que cero.');
  return enElCorte(cuenta, corte, {
    tipo: 'gasto', monto, moneda, categoriaId: 'finanzas', ...(cual !== 'seguro' && { subtipoId: cual }), descripcion: `${CARGOS[cual]} de la tarjeta`,
  });
}

export const ajusteDeCorte = (cuenta, corte, moneda, diferencia) => enElCorte(cuenta, corte, {
  tipo: diferencia > 0 ? 'ajuste_menos' : 'ajuste_mas', monto: Math.abs(diferencia), moneda, descripcion: 'Ajuste sin explicar',
});
