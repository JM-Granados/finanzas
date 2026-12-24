const SIGNO = {
  ingreso: 1, gasto: -1, traslado: -1,
  de_paso_entrada: 1, de_paso_salida: -1,
  me_prestan: 1, abono_mio: -1, presto: -1, abono_recibido: 1,
  ajuste_mas: 1, ajuste_menos: -1,
};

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
