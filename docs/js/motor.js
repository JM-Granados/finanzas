import { pagosPorVencer } from './deudas.js';
import { aCRC, repartir } from './dinero.js';
import { corteDe, diasDePago, sumarDias, sumarMeses, venceDe } from './fechas.js';
import { cambiosDe } from './movimientos.js';
import { resumenTarjeta } from './tarjeta.js';

const MONEDAS = ['CRC', 'USD'];
const sumar = (lista, valor) => lista.reduce((total, objeto) => total + valor(objeto), 0);

export function saldoBanco(cuenta, movimientos, hasta) {
  return sumar(cambiosDe(cuenta, movimientos, hasta), ({ m, signo, monto, moneda }) => {
    if (moneda !== cuenta.moneda) throw new Error(`Falta el monto en ${cuenta.moneda} del movimiento en ${moneda} del ${m.fecha}.`);
    return signo * monto;
  }) + cuenta.saldoInicial;
}

export function enCero({ movimientos, planes, dolar }, cuenta, hoy) {
  if (cuenta.clase !== 'credito') return saldoBanco(cuenta, movimientos, hoy) === 0;
  const { cortes, aFavor } = resumenTarjeta({ cuenta, movimientos, planes, hoy, dolar });
  return MONEDAS.every((moneda) => !aFavor[moneda] && cortes.every(({ pendiente }) => !pendiente[moneda]));
}

export const abiertas = (estado, hoy) => estado.cuentas.filter((cuenta) => cuenta.clase !== 'ahorro' && (!cuenta.terminado || !enCero(estado, cuenta, hoy)));

export function asignacionInicial({ monto, disponible, hoy, vence, pagos }) {
  const quedan = pagos.filter((fecha) => fecha > hoy && fecha <= vence);
  if (monto <= disponible || !quedan.length) return [{ fecha: hoy, monto }];
  return repartir(monto, quedan.length).map((parte, i) => ({ fecha: quedan[i], monto: parte }));
}

export function resumen({ cuentas, movimientos, planes, apartados, deudas = [], fijos = [], dolar, config }, hoy) {
  const { quincena, feriados = [], tasaRef: tasa } = config;
  const activas = cuentas.filter((cuenta) => !cuenta.borrado);
  const tarjetas = activas.filter(({ clase }) => clase === 'credito');

  const banco = sumar(activas.filter(({ clase }) => clase === 'debito'),
    (cuenta) => aCRC(saldoBanco(cuenta, movimientos, hoy), cuenta.moneda, tasa));
  const apartado = sumar(apartados.filter(({ estado, borrado }) => ['activo', 'ahorro'].includes(estado) && !borrado),
    ({ monto, moneda }) => aCRC(monto, moneda, tasa));
  const cortes = tarjetas.flatMap((cuenta) => {
    const suyo = resumenTarjeta({ cuenta, movimientos, planes, hoy, tasa, dolar });
    return suyo.cortes.map((corte) => ({ ...corte, nombre: cuenta.nombre, cuentaId: cuenta.id, partes: porPagar(corte, feriados, tasa), deCuotas: cuotasEn(suyo.planes, corte.corte, tasa) }));
  });

  const minimo = quincena || deudas.length || fijos.length ? sumarMeses(hoy, 1, 31) : hoy;
  const horizonte = tarjetas
    .map(({ diaCorte, diaPago }) => venceDe(sumarMeses(corteDe(hoy, diaCorte), 1, diaCorte), diaPago))
    .reduce((mayor, fecha) => (fecha > mayor ? fecha : mayor), minimo);
  const pagos = pagosPorVencer({ cuentas, deudas, fijos, movimientos, dolar }, hoy, sumarDias(horizonte, 31))
    .map((pago) => ({ ...pago, fecha: quincenaAntesDe(pago.vence, feriados), montos: { [pago.moneda]: pago.monto }, monto: aCRC(pago.monto, pago.moneda, tasa) }));
  const compromisos = [...cortes.flatMap(({ partes }) => partes), ...pagos];
  const separado = [...cortes.flatMap((corte) => loSeparadoEn(corte, feriados, hoy)), ...pagos.filter(({ fecha }) => fecha <= hoy).sort((a, b) => a.vence.localeCompare(b.vence))];
  const confirmadas = new Set(movimientos
    .filter(({ borrado, estado }) => !borrado && estado !== 'ignorado')
    .map((m) => m.quincena));

  const comprometido = sumar(separado, ({ monto }) => monto);
  const disponible = banco - comprometido - apartado;

  const quincenas = [];
  let desde = hoy;
  let queda = disponible;
  for (const fecha of diasDePago(sumarDias(hoy, 1), horizonte, feriados)) {
    const inicio = desde;
    const entra = quincena && !confirmadas.has(fecha) ? aCRC(quincena.monto, quincena.moneda, tasa) : 0;
    const aparta = sumar(compromisos.filter((c) => c.fecha > inicio && c.fecha <= fecha), ({ monto }) => monto);
    queda += entra - aparta;
    quincenas.push({ fecha, entra, comprometido: aparta, queda });
    desde = fecha;
  }

  let tienes = banco - apartado;
  const proximos = [
    ...quincenas.map(({ fecha, entra }) => ({ fecha, clase: 'quincena', nombre: 'Quincena', montos: quincena && { [quincena.moneda]: quincena.monto }, monto: entra })),
    ...cortes.map(({ vence, nombre, cuentaId, pendiente }) => ({ fecha: vence, clase: 'tarjeta', nombre, cuentaId, montos: pendiente, monto: -pendiente.CRC - aCRC(pendiente.USD, 'USD', tasa) })),
    ...pagos.map(({ vence, clase, nombre, montos, monto, tasa: suya }) => ({ fecha: vence, clase, nombre, montos, monto: -monto, ...(suya && { tasa: suya }) })),
  ].filter(({ fecha, monto }) => monto && fecha <= horizonte)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((cada) => ({ ...cada, queda: (tienes += cada.monto) }));
  const margen = Math.min(banco - apartado, ...proximos.map(({ queda }) => queda));

  return { banco, comprometido, separado, apartado, disponible, margen, quincenas, proximos, hasta: horizonte };
}

export function puedoPagar(estado, hoy, { monto, moneda, cuentaId }) {
  const costo = aCRC(monto, moneda, estado.config.tasaRef);
  const antes = resumen(estado, hoy);
  const cuenta = estado.cuentas.find(({ id }) => id === cuentaId);
  if (cuenta.clase === 'debito') {
    const margenDespues = antes.margen - costo;
    return { alcanza: margenDespues >= 0, margenDespues };
  }
  const asignacion = asignacionInicial({
    monto: costo,
    disponible: antes.disponible,
    hoy,
    vence: venceDe(corteDe(hoy, cuenta.diaCorte), cuenta.diaPago),
    pagos: antes.quincenas.map(({ fecha }) => fecha),
  });
  const compra = { tipo: 'gasto', cuentaId, fecha: `${hoy}T23:59`, monto: costo, moneda: 'CRC', asignacion };
  const { margen } = resumen({ ...estado, movimientos: [...estado.movimientos, compra] }, hoy);
  return { alcanza: margen >= 0, margenDespues: margen };
}

function quincenaAntesDe(vence, feriados) {
  return diasDePago(sumarDias(vence, -31), vence, feriados).at(-1);
}

function cuotasEn(planes, corte, tasa) {
  return planes.flatMap(({ id, moneda, cuotas }) => cuotas.filter((cuota) => cuota.corte === corte)
    .map(({ monto, tasa: suya = moneda === 'USD' && tasa }) => ({ id, monto: aCRC(monto, moneda, tasa), ...(suya && { tasa: suya }) })));
}

function loSeparadoEn({ corte, vence, nombre, cuentaId, partes, deCuotas }, feriados, hoy) {
  const monto = sumar(partes.filter(({ fecha }) => fecha <= hoy), (parte) => parte.monto);
  if (!monto) return [];
  let resta = monto;
  const planes = quincenaAntesDe(vence, feriados) > hoy ? [] : deCuotas.map((cuota) => {
    const suyo = Math.min(resta, cuota.monto);
    resta -= suyo;
    return { ...cuota, monto: suyo };
  });
  return [{ clase: 'tarjeta', nombre, cuentaId, corte, vence, monto, compras: resta, cuotas: monto - resta, planes }];
}

function porPagar({ vence, asignado, cuotas, pagado }, feriados, tasa) {
  const paraCuota = quincenaAntesDe(vence, feriados);
  return MONEDAS.flatMap((moneda) => {
    let cubierto = pagado[moneda];
    return [...asignado.filter((parte) => parte.moneda === moneda), { fecha: paraCuota, monto: cuotas[moneda] }]
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map(({ fecha, monto }) => {
        const usado = Math.min(cubierto, monto);
        cubierto -= usado;
        return { fecha, monto: aCRC(monto - usado, moneda, tasa) };
      });
  });
}
