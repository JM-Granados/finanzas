import { avanzar, cobrosPosibles, siguePagandose, ultimoCobro } from './deudas.js';
import { convertir } from './dinero.js';
import { alDia } from './eventos.js';
import { idAutomatico } from './movimientos.js';
import { pagarFijo } from './registro.js';
import { clasificar, pendientes } from './revision.js';

const CERCA = 7;

const juntar = (lista, nuevos) => [...lista.filter(({ id }) => !nuevos.some((nuevo) => nuevo.id === id)), ...nuevos];

const aplicar = (estado, cambios) => ({
  ...estado, ...Object.fromEntries(Object.entries(cambios).map(([tabla, nuevos]) => [tabla, juntar(estado[tabla], nuevos)])),
});

function anotarAporte({ cuentas, movimientos, config: { tasaRef } }, fijo, hoy) {
  const { id: fijoId, proximo, monto, moneda, cuentaId, destinoId } = fijo;
  const origen = cuentas.find((cuenta) => cuenta.id === cuentaId);
  if (proximo > hoy || !origen || !cuentas.some((cuenta) => cuenta.id === destinoId) || !siguePagandose(fijo, cuentas)) return undefined;
  if (origen.moneda !== moneda && !tasaRef) return undefined;
  const sale = { monto: convertir(monto, moneda, origen.moneda, tasaRef), moneda: origen.moneda };
  const id = idAutomatico(fijo);
  return {
    fijos: [avanzar(fijo)],
    movimientos: movimientos.some((m) => m.id === id) ? [] : [{
      id, tipo: 'traslado', fecha: `${proximo}T23:59`, ...sale, ...(sale.moneda !== moneda && { montoDestino: monto, monedaDestino: moneda }), cuentaId, destinoId, fijoId, estado: 'ok', origen: 'manual',
    }],
  };
}

function enlazarCobro(estado, fijo, hoy) {
  const cobro = cobrosPosibles(fijo, estado.movimientos, hoy)
    .find(({ m, mismoMonto, mismoComercio, lejos }) => m.cuentaId && mismoMonto && mismoComercio && lejos <= CERCA)?.m;
  if (!cobro) return undefined;
  const duda = pendientes(estado).find(({ m }) => m === cobro);
  if (duda && duda.pregunta !== 'clasificar') return undefined;
  const { categoriaId, subtipoId } = ultimoCobro(fijo, estado.movimientos);
  const { movimientos: [m] } = duda && !duda.cuotas && categoriaId ? clasificar(estado, cobro, { categoriaId, subtipoId }, hoy) : { movimientos: [cobro] };
  return pagarFijo(estado, fijo, m);
}

export function automaticos(estado, hoy) {
  let actual = estado;
  let cambios = { fijos: [], movimientos: [] };
  const siguiente = (id) => {
    const fijo = actual.fijos.find((otro) => otro.id === id);
    return fijo.destinoId ? anotarAporte(actual, fijo, hoy) : enlazarCobro(actual, alDia(actual, fijo, hoy), hoy);
  };
  for (const { id } of estado.fijos) {
    for (let paso = siguiente(id); paso; paso = siguiente(id)) {
      actual = aplicar(actual, paso);
      cambios = aplicar(cambios, paso);
    }
  }
  return { cambios, estado: actual };
}
