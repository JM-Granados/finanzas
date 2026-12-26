import { avanzar } from './deudas.js';
import { saldoBanco } from './motor.js';
import { cambiosDe } from './movimientos.js';
import { fijoDesde } from './registro.js';

const MAXIMO_DE_APORTES = 1200;

export const ahorrosDe = ({ cuentas }) => cuentas.filter(({ clase, terminado }) => clase === 'ahorro' && !terminado);

export const terminadosDe = ({ cuentas }) => cuentas.filter(({ clase, terminado }) => clase === 'ahorro' && terminado).sort((a, b) => b.terminado.localeCompare(a.terminado));

export const debitosPara = ({ cuentas }, moneda) => cuentas.filter(({ clase, efectivo, terminado }) => clase === 'debito' && !efectivo && !terminado)
  .sort((a, b) => (b.moneda === moneda) - (a.moneda === moneda));

export function totalAhorrado(estado, hoy) {
  const total = { CRC: 0, USD: 0 };
  for (const cuenta of ahorrosDe(estado)) total[cuenta.moneda] += saldoBanco(cuenta, estado.movimientos, hoy);
  for (const { monto, moneda } of estado.apartados.filter(({ estado: cual }) => cual === 'ahorro')) total[moneda] += monto;
  return total;
}

export function historialDe({ movimientos }, cuenta, hoy) {
  const cambios = cambiosDe(cuenta, movimientos, hoy);
  const sumar = (sirve, inicial) => cambios.filter(sirve).reduce((total, { signo, monto }) => total + signo * monto, inicial);
  return {
    guardado: sumar(({ m, signo }) => m.tipo === 'traslado' && signo > 0, cuenta.saldoInicial),
    ganado: sumar(({ m }) => m.tipo.startsWith('ajuste'), 0),
  };
}

function aportesHasta(meta, saldo, { monto, quincenal, cadaMeses }, tasaAnual = 0) {
  const interes = (tasaAnual * (quincenal ? 0.5 : cadaMeses)) / 1200;
  let aportes = 0;
  for (let va = saldo; va < meta && aportes <= MAXIMO_DE_APORTES; aportes += 1) va += monto + (aportes ? va * interes : 0);
  return aportes;
}

export function ahorroDe({ movimientos, fijos }, cuenta, hoy) {
  const { id, meta, tasaAnual } = cuenta;
  const saldo = saldoBanco(cuenta, movimientos, hoy);
  const aporte = fijos.find(({ destinoId }) => destinoId === id);
  const alMes = tasaAnual && { alMes: Math.round((saldo * tasaAnual) / 1200) };
  if (!meta) return { saldo, aporte, ...alMes };
  const falta = Math.max(0, meta.monto - saldo);
  const aportes = aporte && aportesHasta(meta.monto, saldo, aporte, tasaAnual);
  return {
    saldo, aporte, ...alMes, parte: saldo / meta.monto, falta,
    ...(aportes > 0 && aportes <= MAXIMO_DE_APORTES && { llega: avanzar(aporte, aportes - 1).proximo }),
  };
}

export function aporteDesde({ cuentas, config }, datos, cuenta, previo, hoy) {
  const origen = cuentas.find(({ id }) => id === datos.cuentaId);
  if (!origen) throw new Error('Elige de cuál cuenta sale.');
  if (origen.moneda !== cuenta.moneda && !config.tasaRef) throw new Error('Primero escribe el precio del dólar en Ajustes.');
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
