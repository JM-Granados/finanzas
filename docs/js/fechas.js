const texto = (fecha) => fecha.toISOString().slice(0, 10);

function conDia(anio, mes, dia) {
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0));
  return texto(new Date(Date.UTC(anio, mes, Math.min(dia, ultimo.getUTCDate()))));
}

function partes(fecha) {
  const [anio, mes] = fecha.split('-').map(Number);
  return [anio, mes - 1];
}

export function sumarDias(fecha, dias) {
  const nueva = new Date(`${fecha}T00:00Z`);
  nueva.setUTCDate(nueva.getUTCDate() + dias);
  return texto(nueva);
}

export function sumarMeses(fecha, meses, dia) {
  const [anio, mes] = partes(fecha);
  return conDia(anio, mes + meses, dia);
}

export function diasDePago(desde, hasta, feriados) {
  const habil = (fecha) => ![0, 6].includes(new Date(`${fecha}T00:00Z`).getUTCDay())
    && !feriados.includes(fecha) && !feriados.includes(fecha.slice(5));
  const pagos = [];
  for (let mes = sumarMeses(desde, 0, 1); mes <= hasta; mes = sumarMeses(mes, 1, 1)) {
    for (const dia of [15, 31]) {
      let pago = sumarMeses(mes, 0, dia);
      while (!habil(pago)) pago = sumarDias(pago, -1);
      if (pago >= desde && pago <= hasta) pagos.push(pago);
    }
  }
  return pagos;
}

export function corteDe(fecha, diaCorte) {
  const corte = sumarMeses(fecha, 0, diaCorte);
  return fecha.slice(0, 10) <= corte ? corte : sumarMeses(fecha, 1, diaCorte);
}

export function venceDe(corte, diaPago) {
  const vence = sumarMeses(corte, 0, diaPago);
  return vence > corte ? vence : sumarMeses(corte, 1, diaPago);
}

export function ahora(momento = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Costa_Rica', dateStyle: 'short', timeStyle: 'short' })
    .format(momento).replace(' ', 'T');
}
