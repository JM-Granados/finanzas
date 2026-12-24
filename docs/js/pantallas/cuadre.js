import { cuadrar } from '../cuadre.js';
import { saldoBanco } from '../motor.js';
import { leerMonto } from '../registro.js';
import { accion, campo, dinero, fecha, fila, formulario, h, monto } from '../ui.js';
import { avisosDeQuincena } from './comunes.js';

export function cuadre(ctx) {
  const { estado, hoy, momento, guardar } = ctx;
  const cuentas = estado.cuentas.filter(({ clase }) => clase === 'debito');
  if (!cuentas.length) return [h('h1', null, 'Cuadre'), h('p', null, 'Agrega tu cuenta en Ajustes.')];

  return [h('h1', null, 'Cuadre con el banco'), avisosDeQuincena(ctx), cuentas.map((cuenta) => {
    const resultado = h('div', { role: 'status' });
    const marcar = (extra = {}) => guardar({ cuentas: [{ ...cuenta, cuadrado: hoy }], ...extra });
    return h('section', { class: 'tarjeta' },
      h('h2', null, cuenta.nombre),
      fila('Según la app', dinero(saldoBanco(cuenta, estado.movimientos, hoy), cuenta.moneda)),
      cuenta.cuadrado && h('p', { class: 'suave' }, `Cuadrado el ${fecha(cuenta.cuadrado)}`),
      formulario('Comparar', (datos) => {
        const saldoReal = leerMonto(datos.saldo);
        const { diferencia, pistas } = cuadrar({ estado, cuentaId: cuenta.id, saldoReal, hoy });
        if (!diferencia) {
          resultado.replaceChildren(h('p', null, '✓ Cuadra.'), accion('Marcar como cuadrado', () => marcar(), 'principal'));
          return;
        }
        resultado.replaceChildren(
          fila(diferencia > 0 ? 'El banco tiene de más' : 'El banco tiene de menos', dinero(Math.abs(diferencia), cuenta.moneda), 'mal'),
          ...pistas.map((p) => (p.movimientoId
            ? h('a', { class: 'tarjeta', href: `#editar/${p.movimientoId}` }, p.texto)
            : h('p', { class: 'tarjeta' }, p.texto))),
          accion('Crear ajuste sin explicar', () => marcar({ movimientos: [{
            tipo: diferencia > 0 ? 'ajuste_mas' : 'ajuste_menos', monto: Math.abs(diferencia), moneda: cuenta.moneda,
            cuentaId: cuenta.id, fecha: momento(), estado: 'ok', origen: 'manual', descripcion: 'Ajuste sin explicar',
          }] })));
      }, campo('Saldo real en el banco', monto('saldo', { required: true }))),
      resultado);
  })];
}
