import { aCRC } from '../dinero.js';
import { puedoPagar, resumen } from '../motor.js';
import { leerMonto } from '../registro.js';
import { campo, dinero, fecha, fila, formulario, h, monto, selector } from '../ui.js';
import { avisosDeQuincena } from './comunes.js';

export function inicio(ctx) {
  const { estado, hoy } = ctx;
  if (!estado.cuentas.some(({ clase }) => clase === 'debito')) {
    return [h('h1', null, 'Finanzas'), h('p', null, 'Para empezar, agrega tu cuenta, tu tarjeta y tu quincena.'),
      h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes')];
  }
  const r = resumen(estado, hoy);
  const porRevisar = estado.movimientos.filter(({ estado: e }) => e === 'por_revisar').length;
  const cuadrados = estado.cuentas.filter(({ clase }) => clase === 'debito').map(({ cuadrado }) => cuadrado);
  const cuadrado = cuadrados.every(Boolean) && cuadrados.sort()[0];
  const resultado = h('div', { role: 'status' });

  return [
    h('p', { class: 'suave' }, 'Disponible'),
    h('p', { class: `grande ${r.disponible < 0 ? 'mal' : ''}` }, dinero(r.disponible)),
    h('div', { class: 'tarjeta' },
      fila('En el banco', dinero(r.banco)),
      fila('Ya comprometido', dinero(r.comprometido)),
      r.apartado > 0 && fila('Apartado', dinero(r.apartado))),
    h('div', { class: 'tarjeta' },
      r.margen < 0
        ? fila('Te faltan para pagar a tiempo', dinero(-r.margen), 'mal')
        : fila('Puedes gastar sin riesgo', dinero(r.margen)),
      h('p', { class: 'suave' }, 'Cuenta las quincenas que faltan y lo que vence antes.')),
    avisosDeQuincena(ctx),
    porRevisar > 0 && h('a', { class: 'tarjeta', href: '#movimientos' }, `${porRevisar} por revisar`),
    h('p', { class: 'suave' }, cuadrado ? `Cuadrado hasta el ${fecha(cuadrado)}` : 'Todavía no has cuadrado con el banco.'),
    h('h2', null, 'Próximas quincenas'),
    r.quincenas.map((q) => h('div', { class: 'tarjeta' },
      fila(fecha(q.fecha), dinero(q.queda), q.queda < 0 ? 'mal' : ''),
      h('p', { class: 'suave' }, `Entra ${dinero(q.entra)} · comprometido ${dinero(q.comprometido)}`))),
    h('h2', null, '¿Puedo pagar esto?'),
    formulario('Calcular', (datos) => {
      const cuenta = estado.cuentas.find(({ id }) => id === datos.cuentaId);
      const gasto = { monto: leerMonto(datos.monto), moneda: datos.moneda, cuentaId: cuenta.id };
      aCRC(gasto.monto, gasto.moneda, estado.config.tasaRef);
      const { alcanza, margenDespues } = puedoPagar(estado, hoy, gasto);
      resultado.replaceChildren(fila(alcanza ? 'Sí alcanza. Te quedaría' : 'No alcanza. Te faltarían', dinero(Math.abs(margenDespues)), alcanza ? '' : 'mal'));
    },
    campo('Monto', monto('monto', { required: true })),
    campo('Moneda', selector('moneda', [['CRC', 'Colones'], ['USD', 'Dólares']])),
    campo('Con', selector('cuentaId', estado.cuentas.map((c) => [c.id, c.nombre])))),
    resultado,
  ];
}
