import { corteDe, sumarDias, sumarMeses, diasDePago } from '../fechas.js';
import { resumenTarjeta } from '../tarjeta.js';
import { accion, dinero, fecha, fila, h, selector } from '../ui.js';

const montos = (valores) => ['CRC', 'USD'].filter((m) => valores[m]).map((m) => dinero(valores[m], m)).join(' + ') || dinero(0);

export function tarjeta({ estado, hoy, guardar }) {
  const tarjetas = estado.cuentas.filter(({ clase }) => clase === 'credito');
  if (!tarjetas.length) return [h('h1', null, 'Tarjeta'), h('p', null, 'Agrega tu tarjeta en Ajustes.')];

  return tarjetas.map((cuenta) => {
    const r = resumenTarjeta({ cuenta, movimientos: estado.movimientos, planes: estado.planes, hoy, tasa: estado.config.tasaRef });
    const corteActual = corteDe(hoy, cuenta.diaCorte);
    const vivos = r.cortes.filter((c) => (c.corte <= corteActual
      ? c.pendiente.CRC || c.pendiente.USD || c.corte === corteActual
      : c.compras.CRC || c.compras.USD));
    const compras = estado.movimientos.filter((m) => m.cuentaId === cuenta.id && m.tipo === 'gasto' && !m.planId && m.estado !== 'ignorado');

    return h('section', null,
      h('h1', null, cuenta.nombre),
      r.cupo !== null && fila('Cupo disponible', dinero(r.cupo, cuenta.limite.moneda), r.cupo < 0 ? 'mal' : ''),
      (r.aFavor.CRC > 0 || r.aFavor.USD > 0) && fila('A tu favor', montos(r.aFavor)),
      vivos.map((corte) => h('div', { class: 'tarjeta' },
        h('h2', null, `Corte del ${fecha(corte.corte)}`),
        h('p', { class: 'suave' }, `Vence el ${fecha(corte.vence)}`),
        fila('Compras', montos(corte.compras)),
        fila('Cuotas tasa cero', montos(corte.cuotas)),
        fila('Pagado', montos(corte.pagado)),
        fila('Falta pagar', montos(corte.pendiente)),
        ['CRC', 'USD'].filter((m) => corte.corte <= corteActual && corte.pendiente[m] > 0).map((m) => h('a', {
          class: 'boton', href: `#pagar/${cuenta.id}/${m}/${corte.pendiente[m]}`,
        }, `Pagué la tarjeta (${dinero(corte.pendiente[m], m)})`)),
        compras.filter((m) => (m.corte || corteDe(m.fechaCargo || m.fecha, cuenta.diaCorte)) === corte.corte)
          .map((m) => compra(m, cuenta, corte, estado.config.feriados, hoy, guardar)))),
      r.planes.length > 0 && h('h2', null, 'Compras a tasa cero'),
      r.planes.map((p) => h('div', { class: 'tarjeta' },
        fila(estado.planes.find(({ id }) => id === p.id).comercio || 'Compra a cuotas',
          dinero(p.saldo, estado.planes.find(({ id }) => id === p.id).moneda)),
        h('p', { class: 'suave' }, `Quedan ${p.restantes} cuotas`))));
  });
}

function compra(m, cuenta, corte, feriados, hoy, guardar) {
  const pagos = diasDePago(sumarDias(hoy, 1), corte.vence, feriados);
  const elegir = pagos.length > 0 && selector('despues', [['', 'Apartar en otra quincena…'], ...pagos.map((dia) => [dia, `Apartar el ${fecha(dia)}`])], '', {
    'aria-label': 'Apartar en otra quincena',
    onchange: (e) => e.target.value && guardar({ movimientos: [{ ...m, asignacion: [{ fecha: e.target.value, monto: m.monto }] }] }),
  });
  const { corte: movido, ...original } = m;
  return h('div', { class: 'compra' },
    fila(m.comercio || m.descripcion || fecha(m.fecha), dinero(m.monto, m.moneda)),
    elegir,
    movido
      ? accion('Regresar a su corte', () => guardar({ movimientos: [original] }))
      : accion('Entró al corte siguiente', () => guardar({ movimientos: [{ ...m, corte: sumarMeses(corte.corte, 1, cuenta.diaCorte) }] })));
}
