import { enElTiempo } from './analisis.js';
import { totales } from './deudas.js';
import { aCRC } from './dinero.js';
import { saldoBanco } from './motor.js';
import { resumenTarjeta } from './tarjeta.js';

export function patrimonio(estado, hoy) {
  const { cuentas, movimientos, planes, dolar, config: { tasaRef: tasa } } = estado;
  const de = (clase, medir) => cuentas.filter((cuenta) => cuenta.clase === clase).reduce((total, cuenta) => total + medir(cuenta), 0);
  const saldo = (cuenta) => aCRC(saldoBanco(cuenta, movimientos, hoy), cuenta.moneda, tasa);
  const enCuentas = de('debito', saldo);
  const ahorros = de('ahorro', saldo);
  const aFavor = de('credito', (cuenta) => {
    const { aFavor: { CRC, USD } } = resumenTarjeta({ cuenta, movimientos, planes, hoy, tasa, dolar });
    return CRC + aCRC(USD, 'USD', tasa);
  });
  const { debo, meDeben } = totales(estado, hoy);
  return { cuentas: enCuentas, ahorros, debo, meDeben, aFavor, total: enCuentas + ahorros + aFavor - debo };
}

export const patrimonioEnElTiempo = (estado, desde, hasta) => enElTiempo(estado, desde, hasta, (entonces, fecha) => {
  const partes = patrimonio(entonces, fecha);
  return { ...partes, monto: partes.total };
});
