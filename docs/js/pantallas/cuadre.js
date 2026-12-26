import { ajusteDeCorte, cargoDeCorte, cortesCerrados, cuadrar, cuadrarCorte } from '../cuadre.js';
import { corteDe } from '../fechas.js';
import { abiertas, saldoBanco } from '../motor.js';
import { leerMonto } from '../registro.js';
import { accion, cabecera, campo, comoTexto, dinero, fecha, formulario, grupo, h, monto, plegable, renglon, segmentos, selector, subtitulo } from '../ui.js';
import { avisosDeQuincena, filaDeMovimiento } from './comunes.js';

const CARGOS = [['intereses', 'Intereses'], ['comisiones', 'Comisión'], ['seguro', 'Seguro']];
const POR_QUE = { sin_contar: 'La app no está contando esto', repetido: 'Puede estar repetido' };
const escritos = new Map();

export function cuadre(ctx) {
  const { estado, hoy, momento, guardar } = ctx;
  const cuentas = abiertas(estado, hoy).filter(({ clase }) => clase === 'debito');
  const tarjetas = abiertas(estado, hoy).filter(({ clase }) => clase === 'credito');
  if (!cuentas.length && !tarjetas.length) return [cabecera('Cuadre'), h('p', { class: 'nota' }, 'Agrega tu cuenta en Ajustes.')];

  return [cabecera('Cuadre'), h('p', { class: 'nota' }, 'Compara lo que dice la app con el saldo real de tu banco.'), avisosDeQuincena(ctx), cuentas.map((cuenta) => {
    const { efectivo } = cuenta;
    const resultado = h('div', { role: 'status' });
    const marcar = (extra = {}) => guardar({ cuentas: [{ ...cuenta, cuadrado: hoy }], ...extra });
    return h('section', null,
      subtitulo(cuenta.nombre, cuenta.cuadrado && h('span', null, `Cuadrado el ${fecha(cuenta.cuadrado)}`)),
      formulario('Comparar', (datos) => {
        const saldoReal = leerMonto(datos.saldo);
        const { diferencia, pistas } = cuadrar({ estado, cuentaId: cuenta.id, saldoReal, hoy });
        if (!diferencia) {
          resultado.replaceChildren(grupo(renglon({ icono: 'check-circle', color: 'menta', titulo: 'Cuadra', detalle: efectivo ? 'La app dice lo mismo que contaste' : 'La app y el banco dicen lo mismo' })),
            accion('Marcar como cuadrado', () => marcar(), 'principal'));
          return;
        }
        resultado.replaceChildren(
          grupo(
            renglon({ icono: 'x-circle', color: 'rojo', titulo: 'No cuadra', detalle: `${efectivo ? 'Tienes' : 'El banco tiene'} de ${diferencia > 0 ? 'más' : 'menos'}`,
              valor: dinero(Math.abs(diferencia), cuenta.moneda), clase: 'mal' }),
            pistas.map((p) => renglon({ icono: 'magnifying-glass', color: 'amarillo', titulo: 'Revisa esto', detalle: p.texto, href: p.movimientoId && `#editar/${p.movimientoId}` })),
            efectivo && diferencia < 0 && renglon({ icono: 'shopping-bag', color: 'rosa', titulo: 'Falta un gasto', detalle: 'Anota en qué se fue', href: `#nuevo/${cuenta.id}/${cuenta.moneda}/${-diferencia}/${hoy}` })),
          accion('Crear ajuste sin explicar', () => marcar({ movimientos: [{
            tipo: diferencia > 0 ? 'ajuste_mas' : 'ajuste_menos', monto: Math.abs(diferencia), moneda: cuenta.moneda,
            cuentaId: cuenta.id, fecha: momento(), estado: 'ok', origen: 'manual', descripcion: 'Ajuste sin explicar',
          }] })));
      }, grupo(
        renglon({ icono: 'wallet', color: 'menta', titulo: 'Según la app', valor: dinero(saldoBanco(cuenta, estado.movimientos, hoy), cuenta.moneda) }),
        campo(efectivo ? 'Lo que contaste' : 'Según el banco', monto('saldo', { required: true, placeholder: '0' }), { icono: efectivo ? 'coins' : 'bank', color: 'azul' }))),
      resultado);
  }), tarjetas.map((cuenta) => cuadreDeTarjeta(ctx, cuenta))];
}

function cuadreDeTarjeta(ctx, cuenta) {
  const cortes = cortesCerrados(cuenta, ctx.hoy);
  const titulo = subtitulo(cuenta.nombre, cuenta.cuadrado && h('span', null, `Cuadrada hasta el ${fecha(cuenta.cuadrado)}`));
  if (!cortes.length) {
    return h('section', null, titulo,
      h('p', { class: 'nota' }, `Su primer corte cierra el ${fecha(corteDe(ctx.hoy, cuenta.diaCorte))}. Desde el día siguiente lo puedes comparar con tu estado de cuenta.`));
  }
  const resultado = h('div', { role: 'status' });
  const escrito = escritos.get(cuenta.id);
  if (escrito) resultado.replaceChildren(...compararCorte(ctx, cuenta, escrito));
  const pago = (moneda) => monto(moneda, { value: escrito && comoTexto(escrito.banco[moneda]), placeholder: '0' });
  return h('section', null, titulo,
    formulario('Comparar', (datos) => {
      if (!datos.CRC.trim() && !datos.USD.trim()) throw new Error('Escribe cuánto dice en colones o en dólares.');
      const nuevo = { corte: datos.corte, banco: { CRC: leerMonto(datos.CRC || '0'), USD: leerMonto(datos.USD || '0') } };
      escritos.set(cuenta.id, nuevo);
      resultado.replaceChildren(...compararCorte(ctx, cuenta, nuevo));
    }, h('p', { class: 'nota' }, 'Escribe el pago de contado que dice tu estado de cuenta.'), grupo(
      campo('Corte', selector('corte', cortes.map((corte) => [corte, `Del ${fecha(corte)}`]), escrito?.corte), { icono: 'calendar-blank', color: 'naranja' }),
      campo('Colones', pago('CRC'), { icono: 'bank', color: 'azul' }),
      campo('Dólares', pago('USD'), { icono: 'currency-dollar', color: 'verde' }))),
    resultado);
}

function compararCorte(ctx, cuenta, { corte, banco }) {
  const distintos = cuadrarCorte({ estado: ctx.estado, cuentaId: cuenta.id, corte, banco }).filter(({ diferencia }) => diferencia);
  if (distintos.length) return distintos.flatMap((suyo) => noCuadra(ctx, cuenta, corte, suyo));
  return [
    grupo(renglon({ icono: 'check-circle', color: 'menta', titulo: 'Cuadra', detalle: 'La app y tu estado de cuenta dicen lo mismo' })),
    accion('Marcar como cuadrada', () => {
      escritos.delete(cuenta.id);
      return ctx.guardar({ cuentas: [{ ...cuenta, cuadrado: corte }] });
    }, 'principal'),
  ];
}

function noCuadra({ estado, guardar }, cuenta, corte, { moneda, app, diferencia, pistas }) {
  const falta = Math.abs(diferencia);
  const cobraDeMas = diferencia > 0;
  const anotar = (movimiento) => guardar({ movimientos: [movimiento] });
  return [
    grupo(
      renglon({ icono: 'x-circle', color: 'rojo', titulo: 'No cuadra', detalle: cobraDeMas ? 'El banco cobra de más' : 'El banco cobra de menos', valor: dinero(falta, moneda), clase: 'mal' }),
      renglon({ icono: 'wallet', color: 'menta', titulo: 'Según la app', valor: dinero(app, moneda) })),
    ...pistas.map(({ tipo, m, cambio }) => {
      const alSiguiente = cambio?.corte > corte;
      return grupo(
        renglon({ icono: 'magnifying-glass', color: 'amarillo', titulo: 'Puede ser esto', detalle: POR_QUE[tipo] ?? `Quizá entró en ${alSiguiente ? 'el corte siguiente' : 'este corte'}` }),
        filaDeMovimiento(estado, m),
        cambio && accion(alSiguiente ? 'Pasarlo al corte siguiente' : 'Traerlo a este corte', () => anotar(cambio), 'principal'));
    }),
    grupo(
      cobraDeMas && plegable({ icono: 'coins', color: 'amarillo', titulo: 'Es un cargo del banco', detalle: 'Intereses, comisión o seguro' },
        formulario('Anotarlo', (datos) => anotar(cargoDeCorte(cuenta, corte, { monto: leerMonto(datos.monto), moneda, cual: datos.cual })),
          grupo(campo('Monto', monto('monto', { value: comoTexto(falta), required: true }))), segmentos('cual', CARGOS, 'intereses'))),
      renglon(cobraDeMas
        ? { icono: 'shopping-bag', color: 'rosa', titulo: 'Falta una compra', detalle: 'Anótala con su fecha', href: `#nuevo/${cuenta.id}/${moneda}/${falta}/${corte}` }
        : { icono: 'credit-card', color: 'azul', titulo: 'Falta un pago', detalle: 'Anótalo con su fecha', href: `#pagar/${cuenta.id}/${moneda}/${falta}/${corte}` }),
      plegable({ icono: 'scales', color: 'gris', titulo: 'No sé qué es', detalle: 'Queda como ajuste sin explicar' },
        accion('Crear ajuste sin explicar', () => anotar(ajusteDeCorte(cuenta, corte, moneda, diferencia))))),
  ];
}
