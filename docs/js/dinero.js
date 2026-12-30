const MONTO = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;
const SIMBOLOS = { CRC: '₡', USD: '$' };

export function aCentimos(texto) {
  const partes = MONTO.exec(texto.trim());
  if (!partes) throw new Error(`No es un monto válido: ${texto}`);
  const centimos = Number(partes[1].replaceAll(',', '') + (partes[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(centimos)) throw new Error('Ese monto es muy grande.');
  return centimos;
}

export function formato(monto, moneda) {
  const digitos = String(Math.abs(monto)).padStart(3, '0');
  const enteros = digitos.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, '.');
  return `${monto < 0 ? '-' : ''}${SIMBOLOS[moneda]}${enteros},${digitos.slice(-2)}`;
}

export function aCRC(monto, moneda, tasa) {
  if (moneda === 'CRC') return monto;
  if (moneda !== 'USD') throw new Error(`Moneda desconocida: ${moneda}`);
  if (monto === 0) return 0;
  if (!(tasa > 0)) throw new Error('Falta el tipo de cambio del dólar.');
  return Math.round(monto * tasa);
}

export const convertir = (monto, de, a, tasa) => (de === a ? monto : a === 'CRC' ? aCRC(monto, de, tasa) : Math.round(monto / tasa));

export const tasaDel = (dolar = [], dia) => dolar.findLast(({ id }) => id <= dia) ?? dolar[0];

export function repartir(total, n) {
  const parte = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? total - parte * (n - 1) : parte));
}
