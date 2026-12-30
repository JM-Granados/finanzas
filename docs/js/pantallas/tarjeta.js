import { corteDe, sumarDias, sumarMeses, diasDePago, venceDe } from '../fechas.js';
import { abiertas } from '../motor.js';
import { corteDeMovimiento, loQueDebes, planesPorPagar, procesada, resumenTarjeta, SIN_PROCESAR, sinProcesar } from '../tarjeta.js';
import { accion, cabeceraHoja, campo, dinero, enlace, fecha, grupo, h, MONEDAS, plegable, renglon, selector, subtitulo } from '../ui.js';
import { rotulo, simulador } from './comunes.js';

export const montos = (valores) => ['CRC', 'USD'].filter((m) => valores[m]).map((m) => dinero(valores[m], m)).join(' + ') || dinero(0);

const SIN_INTERESES = 'Mira qué pasa si abonas más. A tasa cero no pagas intereses, así que solo terminas antes.';

export function tarjeta({ estado, hoy, guardar, volver }, id) {
  const cabeza = cabeceraHoja('Tarjeta', volver, { icono: 'caret-left', texto: 'Volver' });
  const tarjetas = abiertas(estado, hoy).filter(({ clase }) => clase === 'credito');
  const cuenta = tarjetas.find((suya) => suya.id === id);
  if (!tarjetas.length) return [cabeza, h('p', { class: 'nota' }, 'Agrega tu tarjeta en Ajustes.')];
  if (!cuenta) return [cabeza, grupo(tarjetas.map((suya) => renglon({ icono: 'credit-card', color: 'azul', titulo: suya.nombre, href: `#tarjeta/${suya.id}` })))];

  const datos = { cuenta, movimientos: estado.movimientos, planes: estado.planes, hoy, tasa: estado.config.tasaRef };
  const r = resumenTarjeta(datos);
  const planes = planesPorPagar(datos);
  const abierto = corteDe(hoy, cuenta.diaCorte);
  const debes = loQueDebes(r.cortes, abierto);
  const vivos = r.cortes.filter(({ corte, compras, pendiente }) => (corte <= abierto ? pendiente.CRC || pendiente.USD || corte === abierto : compras.CRC || compras.USD));
  const compras = estado.movimientos.filter((m) => m.cuentaId === cuenta.id && m.tipo === 'gasto' && !m.planId && m.estado !== 'ignorado');
  const hay = (valores) => valores.CRC > 0 || valores.USD > 0;
  const procesado = { CRC: debes.hoy.CRC - r.flotante.CRC, USD: debes.hoy.USD - r.flotante.USD };
  const pague = (moneda, monto, texto, clase) => monto > 0 && enlace(`${texto} ${dinero(monto, moneda)}`, `#pagar/${cuenta.id}/${moneda}/${monto}`, clase);

  return [cabeza,
    grupo(
      renglon({ icono: 'credit-card', color: 'azul', titulo: cuenta.nombre, detalle: `Corta el ${cuenta.diaCorte} · se paga el ${cuenta.diaPago}` }),
      Number.isFinite(r.cupo) && renglon({ icono: 'wallet', color: 'menta', titulo: 'Cupo disponible', valor: dinero(r.cupo, cuenta.limite.moneda), clase: r.cupo < 0 ? 'mal' : '' }),
      hay(r.aFavor) && renglon({ icono: 'arrow-down-left', color: 'verde', titulo: 'A tu favor', valor: montos(r.aFavor), clase: 'entra' }),
      renglon({
        icono: 'coins', color: 'naranja', titulo: 'Debes hoy', valor: montos(debes.hoy),
        detalle: [hay(r.flotante) && `${montos(r.flotante)} sin procesar`, hay(debes.despues) && `Más ${montos(debes.despues)} en cuotas de los próximos meses`].filter(Boolean).join(' · '),
      })),
    h('div', { class: 'botones' }, MONEDAS.map(([moneda]) => [
      r.flotante[moneda] > 0 && pague(moneda, procesado[moneda], 'Pagué lo procesado', 'principal'),
      pague(moneda, debes.hoy[moneda], 'Pagué todo', r.flotante[moneda] > 0 && procesado[moneda] > 0 ? undefined : 'principal'),
    ])),
    hay(debes.hoy) && h('p', { class: 'nota' }, 'Toca Pagué y ahí puedes cambiar el monto.'),
    vivos.map((corte, i) => [
      grupo(plegable({
        icono: 'calendar-blank', color: 'naranja', titulo: `Para el ${fecha(corte.vence)}`, detalle: corte.corte < abierto ? `Cerró el ${fecha(corte.corte)}` : `Cierra el ${fecha(corte.corte)}`, valor: montos(corte.pendiente),
      },
      grupo(
        renglon({ icono: 'shopping-bag', color: 'rosa', titulo: 'Compras', valor: montos(corte.compras) }),
        renglon({ icono: 'coins', color: 'amarillo', titulo: 'Cuotas tasa cero', valor: montos(corte.cuotas) }),
        renglon({ icono: 'check-circle', color: 'verde', titulo: 'Pagado', valor: montos(corte.pagado) })),
      deEsteCorte(compras, cuenta, corte, estado, hoy, guardar))),
      i === 0 && h('div', { class: 'botones' }, MONEDAS.map(([moneda]) => corte.pendiente[moneda] < procesado[moneda] && pague(moneda, corte.pendiente[moneda], 'Pagué'))),
    ]),
    planes.length > 0 && [
      subtitulo('Compras a tasa cero'),
      grupo(planes.map((p) => {
        const plan = estado.planes.find((suyo) => suyo.id === p.id);
        const fila = { icono: 'coins', color: 'amarillo', titulo: plan.comercio || 'Compra a cuotas', detalle: `Quedan ${p.restantes} de ${plan.plazo} cuotas`, valor: dinero(p.saldo, plan.moneda) };
        return p.saldo > 0 ? plegable(fila, simulador(p, plan.moneda, (meses) => venceDe(p.cuotas[meses - 1].corte, cuenta.diaPago), SIN_INTERESES)) : renglon(fila);
      })),
    ]];
}

function deEsteCorte(compras, cuenta, corte, estado, hoy, guardar) {
  const suyas = compras.filter((m) => corteDeMovimiento(m, cuenta, hoy) === corte.corte);
  return suyas.length > 0 && [
    h('p', { class: 'nota' }, 'Toca una compra para apartarla en otra quincena, moverla de corte o marcarla sin procesar.'),
    grupo(suyas.map((m) => compra(m, cuenta, corte, estado, hoy, guardar))),
  ];
}

function compra(m, cuenta, corte, estado, hoy, guardar) {
  const pagos = diasDePago(sumarDias(hoy, 1), corte.vence, estado.config.feriados);
  const { corte: movido, ...original } = m;
  const suyo = corteDe(m.fecha, cuenta.diaCorte);
  return plegable({ ...rotulo(estado, m), valor: dinero(m.monto, m.moneda) },
    pagos.length > 0 && grupo(campo('Apartar en', selector('despues', [['', 'Elegir quincena'], ...pagos.map((dia) => [dia, `El ${fecha(dia)}`])], '', {
      onchange: (e) => e.target.value && guardar({ movimientos: [{ ...m, asignacion: [{ fecha: e.target.value, monto: m.monto }] }] }),
    }))),
    sinProcesar(m) ? [
      accion('Ya se procesó', () => guardar({ movimientos: [{ ...m, fechaCargo: hoy }] })),
      suyo < corte.corte && accion(`Entró en el corte del ${fecha(suyo)}`, () => guardar({ movimientos: [procesada(m)] })),
    ] : accion('Sin procesar', () => guardar({ movimientos: [{ ...original, fechaCargo: SIN_PROCESAR }] })),
    !sinProcesar(m) && (movido
      ? accion('Regresar a su corte', () => guardar({ movimientos: [original] }))
      : accion('Entró al corte siguiente', () => guardar({ movimientos: [{ ...m, corte: sumarMeses(corte.corte, 1, cuenta.diaCorte) }] }))));
}
