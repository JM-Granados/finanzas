const SIGNO = {
  ingreso: 1, gasto: -1, traslado: -1,
  de_paso_entrada: 1, de_paso_salida: -1,
  me_prestan: 1, abono_mio: -1, presto: -1, abono_recibido: 1,
  ajuste_mas: 1, ajuste_menos: -1,
};

export const entra = ({ tipo }) => SIGNO[tipo] > 0;

export const idAutomatico = ({ id, proximo }) => `fijo-${id}-${proximo}`;

export const esAutomatico = ({ id }) => Boolean(id?.startsWith('fijo-'));

export const saleDe = ({ id }, { apartadoId = '' }) => apartadoId === idAutomatico({ id, proximo: apartadoId.slice(-10) });

export function partesDe(m) {
  if (!m.partes) return [m];
  const { partes, categoriaId, subtipoId, montoCuenta, ...resto } = m;
  const cobrado = (repartido) => Math.round((montoCuenta * repartido) / m.monto);
  let repartido = 0;
  return partes.map((parte) => {
    const previo = repartido;
    repartido += parte.monto;
    return { ...resto, ...parte, ...(montoCuenta && { montoCuenta: cobrado(repartido) - cobrado(previo) }) };
  });
}

export function gastoDevuelto(movimientos, { tipo, devuelveId }) {
  if (tipo !== 'ingreso' || !devuelveId) return undefined;
  return movimientos.find((otro) => otro.id === devuelveId && otro.tipo === 'gasto' && otro.estado !== 'ignorado' && !otro.planId
    && partesDe(otro).some((parte) => parte.tipo === 'gasto'));
}

export function costoDe(cuentas, m) {
  if (m.montoCuenta) return { monto: m.montoCuenta, moneda: cuentas.find(({ id }) => id === m.cuentaId).moneda ?? 'CRC' };
  return { monto: m.monto, moneda: m.moneda };
}

export function tasaDeFlex(movimientos) {
  const ultimo = movimientos
    .filter((m) => m.origen === 'flex' && m.montoDestino && m.moneda !== m.monedaDestino)
    .sort((a, b) => a.fecha.localeCompare(b.fecha)).at(-1);
  if (!ultimo) return undefined;
  const [dolares, colones] = ultimo.moneda === 'USD' ? [ultimo.monto, ultimo.montoDestino] : [ultimo.montoDestino, ultimo.monto];
  return Math.round((colones / dolares) * 100) / 100;
}

export function ladosEn(cuenta, m) {
  const cobrado = m.montoCuenta ? { monto: m.montoCuenta, moneda: cuenta.moneda ?? 'CRC' } : { monto: m.monto, moneda: m.moneda };
  return [
    m.cuentaId === cuenta.id && { signo: SIGNO[m.tipo], ...cobrado },
    m.tipo === 'traslado' && m.destinoId === cuenta.id && { signo: 1, monto: m.montoDestino || m.monto, moneda: m.monedaDestino || m.moneda },
  ].filter(Boolean);
}

export function cambiosDe(cuenta, movimientos, hasta) {
  const cambios = [];
  for (const m of movimientos) {
    if (m.borrado || m.estado === 'ignorado') continue;
    if (m.fecha < cuenta.fechaInicial || m.fecha.slice(0, 10) > hasta) continue;
    if (!SIGNO[m.tipo]) throw new Error(`Tipo de movimiento desconocido: ${m.tipo}`);
    cambios.push(...ladosEn(cuenta, m).map((lado) => ({ m, ...lado })));
  }
  return cambios;
}
