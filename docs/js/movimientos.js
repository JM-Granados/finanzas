const SIGNO = {
  ingreso: 1, gasto: -1, traslado: -1,
  de_paso_entrada: 1, de_paso_salida: -1,
  me_prestan: 1, abono_mio: -1, presto: -1, abono_recibido: 1,
  ajuste_mas: 1, ajuste_menos: -1,
};

export const entra = ({ tipo }) => SIGNO[tipo] > 0;

export function costoDe(cuentas, m, interes) {
  if (interes) return { monto: interes, moneda: m.moneda };
  if (m.montoCuenta) return { monto: m.montoCuenta, moneda: cuentas.find(({ id }) => id === m.cuentaId).moneda };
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

export function cambiosDe(cuenta, movimientos, hasta) {
  const cambios = [];
  for (const m of movimientos) {
    if (m.borrado || m.estado === 'ignorado') continue;
    if (m.fecha < cuenta.fechaInicial || m.fecha.slice(0, 10) > hasta) continue;
    if (!SIGNO[m.tipo]) throw new Error(`Tipo de movimiento desconocido: ${m.tipo}`);
    if (m.cuentaId === cuenta.id) {
      const cobrado = m.montoCuenta ? { monto: m.montoCuenta, moneda: cuenta.moneda } : { monto: m.monto, moneda: m.moneda };
      cambios.push({ m, signo: SIGNO[m.tipo], ...cobrado });
    }
    if (m.tipo === 'traslado' && m.destinoId === cuenta.id) {
      cambios.push({ m, signo: 1, monto: m.montoDestino || m.monto, moneda: m.monedaDestino || m.moneda });
    }
  }
  return cambios;
}
