import { diasDePago, sumarDias } from './fechas.js';
import { saldoBanco } from './motor.js';
import { cambiosDe } from './movimientos.js';
import { resumenTarjeta } from './tarjeta.js';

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

  const ordenados = cambios.toSorted((a, b) => a.m.fecha.localeCompare(b.m.fecha));
  ordenados.forEach((cambio, i) => {
    const parecido = ordenados.slice(0, i).some((previo) => previo.monto === cambio.monto && previo.signo === cambio.signo
      && (previo.m.comercio ?? previo.m.descripcion) === (cambio.m.comercio ?? cambio.m.descripcion)
      && Date.parse(cambio.m.fecha) - Date.parse(previo.m.fecha) <= 86400000);
    if (parecido && explica(cambio)) {
      pistas.push({ tipo: 'duplicado', movimientoId: cambio.m.id, texto: 'Puede estar repetido.' });
    }
  });

  const { quincena } = estado.config;
  if (quincena?.cuentaId === cuentaId && quincena.moneda === cuenta.moneda && quincena.monto === diferencia
    && quincenasPendientes(estado, hoy).length) {
    pistas.push({ tipo: 'quincena', texto: 'Parece la quincena que todavía no confirmas.' });
  }

  const tarjetas = estado.cuentas.filter(({ clase }) => clase === 'credito');
  const pendientes = tarjetas.flatMap((tarjeta) => resumenTarjeta({
    cuenta: tarjeta, movimientos: estado.movimientos, planes: estado.planes, hoy, tasa: estado.config.tasaRef,
  }).cortes.map(({ pendiente }) => pendiente[cuenta.moneda]));
  if (pendientes.includes(-diferencia)) {
    pistas.push({ tipo: 'pago_tarjeta', texto: 'Parece un pago de tarjeta sin registrar.' });
  }
  return { diferencia, pistas };
}
