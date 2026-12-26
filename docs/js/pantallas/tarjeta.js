import { corteDe, sumarDias, sumarMeses, diasDePago, venceDe } from '../fechas.js';
import { abiertas } from '../motor.js';
import { resumenTarjeta } from '../tarjeta.js';
import { accion, cabeceraHoja, campo, dinero, fecha, grupo, h, plegable, renglon, selector, subtitulo } from '../ui.js';
import { rotulo, simulador } from './comunes.js';

export const montos = (valores) => ['CRC', 'USD'].filter((m) => valores[m]).map((m) => dinero(valores[m], m)).join(' + ') || dinero(0);

const SIN_INTERESES = 'Mira qué pasa si abonas más. A tasa cero no pagas intereses, así que solo terminas antes.';

export function tarjeta({ estado, hoy, guardar, volver }) {
  const cabeza = cabeceraHoja('Tarjeta', volver, { icono: 'caret-left', texto: 'Volver' });
  const tarjetas = abiertas(estado, hoy).filter(({ clase }) => clase === 'credito');
  if (!tarjetas.length) return [cabeza, h('p', { class: 'nota' }, 'Agrega tu tarjeta en Ajustes.')];

  return [cabeza, tarjetas.map((cuenta) => {
    const r = resumenTarjeta({ cuenta, movimientos: estado.movimientos, planes: estado.planes, hoy, tasa: estado.config.tasaRef });
    const corteActual = corteDe(hoy, cuenta.diaCorte);
    const vivos = r.cortes.filter((c) => (c.corte <= corteActual
      ? c.pendiente.CRC || c.pendiente.USD || c.corte === corteActual
      : c.compras.CRC || c.compras.USD));
    const compras = estado.movimientos.filter((m) => m.cuentaId === cuenta.id && m.tipo === 'gasto' && !m.planId && m.estado !== 'ignorado');

    return h('section', null,
      grupo(
        renglon({ icono: 'credit-card', color: 'azul', titulo: cuenta.nombre, detalle: `Corta el ${cuenta.diaCorte} · se paga el ${cuenta.diaPago}` }),
        Number.isFinite(r.cupo) && renglon({ icono: 'wallet', color: 'menta', titulo: 'Cupo disponible', valor: dinero(r.cupo, cuenta.limite.moneda), clase: r.cupo < 0 ? 'mal' : '' }),
        (r.aFavor.CRC > 0 || r.aFavor.USD > 0) && renglon({ icono: 'arrow-down-left', color: 'verde', titulo: 'A tu favor', valor: montos(r.aFavor), clase: 'entra' })),
      vivos.map((corte) => [
        subtitulo(`Corte del ${fecha(corte.corte)}`, h('span', null, `Vence el ${fecha(corte.vence)}`)),
        grupo(
          renglon({ icono: 'shopping-bag', color: 'rosa', titulo: 'Compras', valor: montos(corte.compras) }),
          renglon({ icono: 'coins', color: 'amarillo', titulo: 'Cuotas tasa cero', valor: montos(corte.cuotas) }),
          renglon({ icono: 'check-circle', color: 'verde', titulo: 'Pagado', valor: montos(corte.pagado) }),
          renglon({ icono: 'calendar-blank', color: 'naranja', titulo: 'Falta pagar', valor: montos(corte.pendiente) })),
        h('div', { class: 'botones' }, ['CRC', 'USD'].filter((m) => corte.corte <= corteActual && corte.pendiente[m] > 0).map((m) => h('a', {
          class: 'boton', href: `#pagar/${cuenta.id}/${m}/${corte.pendiente[m]}`,
        }, `Pagué ${dinero(corte.pendiente[m], m)}`))),
        deEsteCorte(compras, cuenta, corte, estado, hoy, guardar),
      ]),
      r.planes.length > 0 && [
        subtitulo('Compras a tasa cero'),
        grupo(r.planes.map((p) => {
          const plan = estado.planes.find(({ id }) => id === p.id);
          const datos = { icono: 'coins', color: 'amarillo', titulo: plan.comercio || 'Compra a cuotas', detalle: `Quedan ${p.restantes} de ${plan.plazo} cuotas`, valor: dinero(p.saldo, plan.moneda) };
          return p.saldo > 0 ? plegable(datos, simulador(p, plan.moneda, (meses) => venceDe(p.cuotas[meses - 1].corte, cuenta.diaPago), SIN_INTERESES)) : renglon(datos);
        })),
      ]);
  })];
}

function deEsteCorte(compras, cuenta, corte, estado, hoy, guardar) {
  const suyas = compras.filter((m) => (m.corte || corteDe(m.fechaCargo || m.fecha, cuenta.diaCorte)) === corte.corte);
  return suyas.length > 0 && [
    h('p', { class: 'nota' }, 'Toca una compra para apartarla en otra quincena o moverla de corte.'),
    grupo(suyas.map((m) => compra(m, cuenta, corte, estado, hoy, guardar))),
  ];
}

function compra(m, cuenta, corte, estado, hoy, guardar) {
  const pagos = diasDePago(sumarDias(hoy, 1), corte.vence, estado.config.feriados);
  const { corte: movido, ...original } = m;
  return plegable({ ...rotulo(estado, m), valor: dinero(m.monto, m.moneda) },
    pagos.length > 0 && grupo(campo('Apartar en', selector('despues', [['', 'Elegir quincena'], ...pagos.map((dia) => [dia, `El ${fecha(dia)}`])], '', {
      onchange: (e) => e.target.value && guardar({ movimientos: [{ ...m, asignacion: [{ fecha: e.target.value, monto: m.monto }] }] }),
    }))),
    movido
      ? accion('Regresar a su corte', () => guardar({ movimientos: [original] }))
      : accion('Entró al corte siguiente', () => guardar({ movimientos: [{ ...m, corte: sumarMeses(corte.corte, 1, cuenta.diaCorte) }] })));
}
