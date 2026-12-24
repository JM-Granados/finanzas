import { cuadrar } from '../cuadre.js';
import { saldoBanco } from '../motor.js';
import { leerMonto } from '../registro.js';
import { accion, cabecera, campo, dinero, fecha, formulario, grupo, h, monto, renglon, subtitulo } from '../ui.js';
import { avisosDeQuincena } from './comunes.js';

export function cuadre(ctx) {
  const { estado, hoy, momento, guardar } = ctx;
  const cuentas = estado.cuentas.filter(({ clase }) => clase === 'debito');
  if (!cuentas.length) return [cabecera('Cuadre'), h('p', { class: 'nota' }, 'Agrega tu cuenta en Ajustes.')];

  return [cabecera('Cuadre'), h('p', { class: 'nota' }, 'Compara lo que dice la app con el saldo real de tu banco.'), avisosDeQuincena(ctx), cuentas.map((cuenta) => {
    const resultado = h('div', { role: 'status' });
    const marcar = (extra = {}) => guardar({ cuentas: [{ ...cuenta, cuadrado: hoy }], ...extra });
    return h('section', null,
      subtitulo(cuenta.nombre, cuenta.cuadrado && h('span', null, `Cuadrado el ${fecha(cuenta.cuadrado)}`)),
      formulario('Comparar', (datos) => {
        const saldoReal = leerMonto(datos.saldo);
        const { diferencia, pistas } = cuadrar({ estado, cuentaId: cuenta.id, saldoReal, hoy });
        if (!diferencia) {
          resultado.replaceChildren(grupo(renglon({ icono: 'check-circle', color: 'menta', titulo: 'Cuadra', detalle: 'La app y el banco dicen lo mismo' })),
            accion('Marcar como cuadrado', () => marcar(), 'principal'));
          return;
        }
        resultado.replaceChildren(
          grupo(
            renglon({ icono: 'x-circle', color: 'rojo', titulo: 'No cuadra', detalle: diferencia > 0 ? 'El banco tiene de más' : 'El banco tiene de menos',
              valor: dinero(Math.abs(diferencia), cuenta.moneda), clase: 'mal' }),
            pistas.map((p) => renglon({ icono: 'magnifying-glass', color: 'amarillo', titulo: 'Revisa esto', detalle: p.texto, href: p.movimientoId && `#editar/${p.movimientoId}` }))),
          accion('Crear ajuste sin explicar', () => marcar({ movimientos: [{
            tipo: diferencia > 0 ? 'ajuste_mas' : 'ajuste_menos', monto: Math.abs(diferencia), moneda: cuenta.moneda,
            cuentaId: cuenta.id, fecha: momento(), estado: 'ok', origen: 'manual', descripcion: 'Ajuste sin explicar',
          }] })));
      }, grupo(
        renglon({ icono: 'wallet', color: 'menta', titulo: 'Según la app', valor: dinero(saldoBanco(cuenta, estado.movimientos, hoy), cuenta.moneda) }),
        campo('Según el banco', monto('saldo', { required: true, placeholder: '0' }), { icono: 'bank', color: 'azul' }))),
      resultado);
  })];
}
