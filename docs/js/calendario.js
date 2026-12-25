import { ahorrosDe } from './ahorros.js';
import { resumen } from './motor.js';

export function calendario(estado, hoy) {
  const { proximos, quincenas, margen, hasta } = resumen(estado, hoy);
  const vencen = ahorrosDe(estado).filter(({ vence }) => vence > hoy && vence <= hasta)
    .map(({ vence, nombre }) => ({ fecha: vence, clase: 'objetivo', nombre }));
  return {
    proximos: [...proximos, ...vencen].sort((a, b) => a.fecha.localeCompare(b.fecha)), quincenas,
    masBajo: proximos.find(({ queda }) => queda === margen) ?? { queda: margen, fecha: hoy },
  };
}
