import { abonar } from './deudas.js';

const MAXIMO_DE_MESES = 1200;
const VECES_AL_MES = { una: 0, mes: 1, quincena: 2 };

export function proyectar({ saldo, tasaAnual, cuota, cuotas = [] }, extra = 0, cada = 'una') {
  let queda = cada === 'una' ? saldo - extra : saldo;
  let intereses = 0;
  let meses = 0;
  while (queda > 0) {
    if (meses === MAXIMO_DE_MESES) return null;
    const pago = abonar({ saldo: queda, tasaAnual }, (cuotas[meses]?.monto ?? cuota) + extra * VECES_AL_MES[cada]);
    queda = pago.saldo;
    intereses += pago.interes;
    meses += 1;
  }
  return { meses, intereses };
}
