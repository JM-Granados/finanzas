import { deudaEnElTiempo, inicioDe, porCategoria, porQuincena } from './analisis.js';
import { sumarDias } from './fechas.js';
import { elegirPeriodo } from './periodos.js';
import { presupuestos } from './presupuesto.js';

const DIAS_A_LA_VISTA = 5;

const ultima = (estado, hoy) => elegirPeriodo(estado, 'quincena', undefined, hoy).previo;

export function cierreReciente(estado, hoy) {
  const previo = ultima(estado, hoy);
  return previo && inicioDe(estado, hoy) <= previo.desde && hoy <= sumarDias(previo.hasta, DIAS_A_LA_VISTA) ? previo : undefined;
}

export function cierreDe(estado, pedido, hoy) {
  const { periodo, hasta, anterior } = elegirPeriodo(estado, 'quincena', pedido ?? ultima(estado, hoy)?.id, hoy);
  const [{ entra, sale }] = porQuincena(estado, periodo.desde, hasta);
  const { categorias } = presupuestos(estado, periodo, hoy);
  const vispera = [inicioDe(estado, hoy), sumarDias(periodo.desde, -1)].sort()[1];
  const deuda = deudaEnElTiempo(estado, vispera, hasta);
  return {
    periodo, cerrado: periodo.hasta < hoy, entro: entra, gasto: sale,
    antes: anterior && porCategoria(estado, ...anterior).total,
    conTope: categorias.some(({ queda }) => queda !== undefined), pasadas: categorias.filter(({ queda }) => queda < 0),
    deuda: { antes: deuda[0].monto, despues: deuda.at(-1).monto },
  };
}
