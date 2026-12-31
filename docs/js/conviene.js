import { pagosPorVencer } from './deudas.js';
import { aCRC } from './dinero.js';
import { fuentesDe } from './eventos.js';
import { corteDe, diasDePago, sumarDias, sumarMeses, venceDe } from './fechas.js';
import { abiertas, resumen, saldoBanco } from './motor.js';
import { elegirPeriodo } from './periodos.js';
import { gastosEsperados, ingresosEsperados, SALARIO } from './presupuesto.js';
import { exigir } from './registro.js';
import { resumenTarjeta } from './tarjeta.js';

const COLCHON = 0.1;

const sumar = (lista, valor) => lista.reduce((total, objeto) => total + valor(objeto), 0);
const porTipo = ({ tipos }) => tipos.some(({ queda }) => queda !== undefined);

function topeDeCompra(categorias, { categoriaId, subtipoId }) {
  const suya = categorias.find(({ id }) => id === categoriaId);
  return (suya && porTipo(suya) ? suya.tipos.find(({ id }) => id === subtipoId) : suya)?.queda;
}

export function tramosDe(estado, hoy) {
  const { banco, apartado, proximos, hasta } = resumen(estado, hoy);
  const unMes = sumarMeses(hoy, 1, 31);
  const pagos = diasDePago(sumarDias(hoy, 1), hasta > unMes ? hasta : unMes, estado.config.feriados);
  const inicios = [elegirPeriodo(estado, 'quincena', undefined, hoy).periodo.desde, ...pagos];
  const tienes = banco - apartado;
  let queda = tienes;
  const tramos = pagos.map((siguiente, i) => {
    const quincena = { desde: inicios[i], hasta: sumarDias(siguiente, -1) };
    const periodo = { ...quincena, quincenas: [quincena] };
    const suyos = proximos.filter(({ fecha }) => fecha <= quincena.hasta && (i === 0 || fecha >= quincena.desde));
    const { categorias } = gastosEsperados(estado, periodo, hoy);
    const gastos = sumar(categorias.flatMap((suya) => (porTipo(suya) ? suya.tipos : [suya])), (suyo) => Math.max(0, suyo.queda ?? 0));
    const otros = sumar(ingresosEsperados(estado, periodo, hoy).tipos.filter(({ id }) => id !== SALARIO), ({ tope = 0, entro }) => Math.max(0, tope - entro));
    queda += sumar(suyos, ({ monto }) => monto) + otros - gastos;
    return { ...quincena, pagos: suyos, categorias, gastos, otros, queda };
  });
  return { tienes, tramos };
}

function medioDePago(estado, hoy, { monto, moneda }, costo) {
  const { movimientos, planes, dolar, config: { tasaRef: tasa } } = estado;
  const enUso = abiertas(estado, hoy).filter(({ terminado }) => !terminado);
  const tarjetas = enUso.filter(({ clase }) => clase === 'credito').map((cuenta) => {
    const ver = (suyos) => resumenTarjeta({ cuenta, movimientos: suyos, planes, hoy, tasa, dolar });
    const { cupo, cortes } = ver(movimientos);
    return {
      cuenta, cupo, vence: venceDe(corteDe(hoy, cuenta.diaCorte), cuenta.diaPago),
      cabe: !(ver([...movimientos, { tipo: 'gasto', cuentaId: cuenta.id, fecha: `${hoy}T23:59`, monto, moneda }]).cupo < 0),
      atrasada: cortes.some(({ vence, pendiente }) => vence < hoy && (pendiente.CRC > 0 || pendiente.USD > 0)),
    };
  }).sort((a, b) => b.vence.localeCompare(a.vence));
  const buena = tarjetas.find(({ cabe, atrasada }) => cabe && !atrasada);
  if (buena) return { clase: 'credito', cuenta: buena.cuenta, vence: buena.vence };
  const [debito] = enUso.filter(({ clase }) => clase === 'debito')
    .map((cuenta) => ({ cuenta, saldo: aCRC(saldoBanco(cuenta, movimientos, hoy), cuenta.moneda, tasa) })).sort((a, b) => b.saldo - a.saldo);
  const mala = tarjetas.find(({ atrasada }) => !atrasada) ?? tarjetas[0];
  return {
    clase: debito?.saldo >= costo ? 'debito' : 'ninguno', cuenta: debito?.cuenta,
    ...(mala && { porque: mala.atrasada ? 'atrasada' : 'cupo', tarjeta: mala.cuenta, cupo: mala.cupo }),
  };
}

function loQueDejas({ quincena, tasaRef }) {
  if (!quincena) return { ideal: 0, minimo: 0 };
  const { monto, moneda, minimo = 0, ideal = Math.max(minimo, Math.round(monto * COLCHON)) } = quincena;
  return { ideal: aCRC(ideal, moneda, tasaRef), minimo: aCRC(minimo, moneda, tasaRef) };
}

function loApartado(estado, hoy, { apartadoId }, hasta) {
  const fuente = fuentesDe(estado, hoy).find(({ id }) => id === apartadoId);
  if (!fuente) return [];
  const pagos = fuente.fijo ? pagosPorVencer({ fijos: [fuente.fijo], movimientos: [], dolar: estado.dolar }, hoy, hasta) : [{ ...fuente, vence: fuente.fecha }];
  return pagos.map(({ vence, monto, moneda }) => ({ fecha: vence, monto: aCRC(monto, moneda, estado.config.tasaRef) }));
}

export function conviene(estado, hoy, compra) {
  exigir(compra.monto > 0, 'Escribe un monto mayor que cero.');
  const costo = aCRC(compra.monto, compra.moneda, estado.config.tasaRef);
  const { ideal, minimo } = loQueDejas(estado.config);
  const { tienes, tramos } = tramosDe(estado, hoy);
  const medio = medioDePago(estado, hoy, compra, costo);
  const apartado = loApartado(estado, hoy, compra, tramos.at(-1).hasta);

  const evaluar = (i, cobro = hoy) => {
    const { desde, categorias } = tramos[i];
    const suyo = apartado.filter(({ fecha }) => i === 0 || fecha >= desde);
    const tope = suyo.length ? suyo[0].monto : topeDeCompra(categorias, compra);
    const extra = Math.max(0, costo - Math.max(0, tope ?? 0));
    let antes = tramos[i - 1]?.queda ?? tienes;
    const camino = tramos.slice(i).map((tramo) => {
      const cubierto = suyo.length ? sumar(suyo.filter(({ fecha }) => fecha <= tramo.hasta), ({ monto }) => monto) : costo - extra;
      const pagado = tramo.hasta < cobro ? 0 : Math.max(0, costo - cubierto);
      const queda = tramo.queda - pagado;
      const entra = sumar(tramo.pagos, ({ monto }) => Math.max(0, monto)) + tramo.otros;
      const sale = antes + entra - queda;
      antes = queda;
      return { tramo, compra: pagado, queda, entra, sale };
    });
    const [peor] = camino.toSorted((a, b) => a.queda - b.queda);
    return { desde, extra, tope, camino, ...peor };
  };

  const ahora = evaluar(0, medio.vence);
  const puede = medio.clase !== 'ninguno' && ahora.queda >= minimo;
  const holgado = puede && ahora.queda >= ideal;
  const despues = tramos.slice(1).map((_, i) => evaluar(i + 1));
  const espera = holgado ? undefined : despues.find(({ queda }) => queda >= ideal) ?? (puede ? undefined : despues.find(({ queda }) => queda >= minimo));
  const veredicto = holgado ? 'dale' : espera ? 'espera' : puede ? 'justo' : 'no';
  return { veredicto, puede, costo, medio, ahora, espera, tienes, tramos, ideal, minimo };
}

export function loQuePasaEn({ tramo: { pagos, otros, categorias }, compra }, antes) {
  const gastos = categorias.map((suya) => {
    const tipos = porTipo(suya) ? suya.tipos.filter(({ queda }) => queda > 0) : [];
    return { id: suya.id, tipos, monto: -(porTipo(suya) ? sumar(tipos, ({ queda }) => queda) : suya.queda ?? 0) };
  }).filter(({ monto }) => monto < 0);
  return { pagos, otros, gastos, compra: (antes?.compra ?? 0) - compra };
}

export function cuentasHasta({ tienes, tramos }, { tramo, compra }) {
  const suyos = tramos.slice(0, tramos.indexOf(tramo) + 1);
  const cambios = suyos.flatMap(({ pagos }) => pagos);
  const juntar = (lista) => ({ monto: sumar(lista, ({ monto }) => -monto), nombres: [...new Set(lista.map(({ nombre }) => nombre))] });
  const entradas = cambios.filter(({ monto }) => monto > 0);
  const salen = cambios.filter(({ monto }) => monto < 0);
  const otros = sumar(suyos, (tramo) => tramo.otros);
  return {
    tienes, compra, gastos: sumar(suyos, ({ gastos }) => gastos), otros, quincenas: entradas.length, entra: sumar(entradas, ({ monto }) => monto) + otros,
    pagos: juntar(salen.filter(({ clase }) => clase !== 'evento')), fechas: juntar(salen.filter(({ clase }) => clase === 'evento')),
  };
}
