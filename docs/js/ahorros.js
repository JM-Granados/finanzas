import { avanzar } from './deudas.js';
import { saldoBanco } from './motor.js';
import { fijoDesde } from './registro.js';

const MAXIMO_DE_APORTES = 1200;

export const ahorrosDe = ({ cuentas }) => cuentas.filter(({ clase }) => clase === 'ahorro');

export function totalAhorrado(estado, hoy) {
  const total = { CRC: 0, USD: 0 };
  for (const cuenta of ahorrosDe(estado)) total[cuenta.moneda] += saldoBanco(cuenta, estado.movimientos, hoy);
  for (const { monto, moneda } of estado.apartados.filter(({ estado: cual }) => cual === 'ahorro')) total[moneda] += monto;
  return total;
}

export function ahorroDe({ movimientos, fijos }, cuenta, hoy) {
  const { id, meta } = cuenta;
  const saldo = saldoBanco(cuenta, movimientos, hoy);
  const aporte = fijos.find(({ destinoId }) => destinoId === id);
  if (!meta) return { saldo, aporte };
  const falta = Math.max(0, meta.monto - saldo);
  const aportes = aporte && Math.ceil(falta / aporte.monto);
  return {
    saldo, aporte, parte: saldo / meta.monto, falta,
    ...(aportes > 0 && aportes <= MAXIMO_DE_APORTES && { llega: avanzar(aporte, aportes - 1).proximo }),
  };
}

export function aporteDesde(datos, cuenta, previo, hoy) {
  if (!datos.cuentaId) throw new Error('Elige de cuál cuenta sale.');
  const aporte = fijoDesde({ ...datos, nombre: cuenta.nombre, moneda: cuenta.moneda, destinoId: cuenta.id }, previo);
  if (aporte.proximo < hoy) throw new Error('El próximo aporte va de hoy en adelante. Los anteriores ya están en tu saldo.');
  return aporte;
}

export function actualizarSaldo({ movimientos }, cuenta, real, momento) {
  const diferencia = real - saldoBanco(cuenta, movimientos, momento.slice(0, 10));
  return {
    movimientos: diferencia ? [{
      tipo: diferencia > 0 ? 'ajuste_mas' : 'ajuste_menos', monto: Math.abs(diferencia), moneda: cuenta.moneda, cuentaId: cuenta.id,
      fecha: momento, estado: 'ok', origen: 'manual', descripcion: diferencia > 0 ? 'Rendimientos' : 'Bajó el saldo',
    }] : [],
  };
}
