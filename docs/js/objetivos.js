import { actualizarSaldo, ahorrosDe, aporteDesde } from './ahorros.js';
import { avanzar } from './deudas.js';
import { formato } from './dinero.js';
import { saldoBanco } from './motor.js';
import { cuentaDesde } from './registro.js';

const COMISION = { CRC: [0.015, 300000], USD: [0.004, 600] };
const DE_QUINCENA_A_QUINCENA = 20;

function exigir(condicion, mensaje) {
  if (!condicion) throw new Error(mensaje);
}

export const objetivosVencidos = (estado, hoy) => ahorrosDe(estado).filter(({ vence }) => vence <= hoy);

export function objetivoDesde(estado, datos, momento) {
  exigir(datos.vence, 'Elige cuándo vence.');
  const cuenta = { id: crypto.randomUUID(), ...cuentaDesde({ ...datos, clase: 'ahorro', saldo: datos.saldo.trim() || '0' }, undefined, momento) };
  const cuota = aporteDesde(estado, datos, cuenta, undefined, momento.slice(0, 10));
  exigir(cuota.proximo < cuenta.vence, 'El próximo rebajo tiene que ser antes de que venza.');
  return { cuentas: [cuenta], fijos: [cuota] };
}

export function alVencer({ movimientos, fijos }, cuenta, hoy) {
  const cuota = fijos.find(({ destinoId }) => destinoId === cuenta.id);
  let total = saldoBanco(cuenta, movimientos, hoy);
  for (let cada = cuota; cada?.proximo < cuenta.vence; cada = avanzar(cada)) total += cada.monto;
  return total;
}

export function comisionDe(monto, moneda) {
  const [parte, minimo] = COMISION[moneda];
  return Math.max(minimo, Math.round(monto * parte));
}

const cerrar = ({ fijos }, cuenta, momento) => ({
  cuentas: [{ ...cuenta, terminado: momento.slice(0, 10) }],
  fijos: fijos.filter(({ destinoId }) => destinoId === cuenta.id).map((cuota) => ({ ...cuota, borrado: true })),
});

const salida = ({ id, moneda }, momento, datos) => ({ cuentaId: id, moneda, fecha: momento, estado: 'ok', origen: 'manual', ...datos });

export function terminarObjetivo(estado, cuenta, { real, destinoId }, momento) {
  exigir(destinoId, 'Elige a cuál cuenta lo pasaste.');
  return {
    movimientos: [
      ...actualizarSaldo(estado, cuenta, real, momento).movimientos,
      ...(real > 0 ? [salida(cuenta, momento, { tipo: 'traslado', monto: real, destinoId })] : []),
    ],
    ...cerrar(estado, cuenta, momento),
  };
}

export function sacarAntes(estado, cuenta, { monto, comision, destinoId }, momento) {
  const saldo = saldoBanco(cuenta, estado.movimientos, momento.slice(0, 10));
  exigir(monto > 0, 'Escribe cuánto vas a sacar.');
  exigir(monto <= saldo, `Tienes ${formato(saldo, cuenta.moneda)} ahorrados.`);
  exigir(comision < monto, 'La comisión se lleva todo lo que sacas.');
  exigir(destinoId, 'Elige a cuál cuenta lo pasas.');
  return {
    movimientos: [
      ...(comision > 0 ? [salida(cuenta, momento, { tipo: 'gasto', monto: comision, categoriaId: 'finanzas', subtipoId: 'comisiones', descripcion: `Comisión de ${cuenta.nombre}` })] : []),
      salida(cuenta, momento, { tipo: 'traslado', monto: monto - comision, destinoId }),
    ],
    ...(monto === saldo && cerrar(estado, cuenta, momento)),
  };
}

export function otroIgual({ movimientos }, { id, nombre, moneda }) {
  const [ultima, anterior] = movimientos.filter(({ destinoId, fijoId }) => destinoId === id && fijoId).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const dias = anterior && (Date.parse(ultima.fecha.slice(0, 10)) - Date.parse(anterior.fecha.slice(0, 10))) / 86400000;
  return { nombre, moneda, monto: ultima?.montoDestino ?? ultima?.monto, cuentaId: ultima?.cuentaId, cadaMeses: dias < DE_QUINCENA_A_QUINCENA ? 'quincena' : '1' };
}
