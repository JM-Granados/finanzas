import { deudasPara, esPrestamo, interesesDe, verDeuda } from '../deudas.js';
import { borrarMovimiento, leerMonto, movimientoDesde, pagarFijo, prestamoDesde } from '../registro.js';
import { personaDe } from '../revision.js';
import {
  accion, cabecera, cabeceraHoja, campo, comoTexto, diaCercano, dinero, entrada, formulario, grupo, h, interruptor, monto, renglon, segmentos, selector, subtitulo,
} from '../ui.js';
import { eleccionDeCategoria, filaDeMovimiento, gastoDelDia, nombreDeTipo, rotulo } from './comunes.js';

const TIPOS = [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['traslado', 'Traslado'], ['de_paso', 'De paso']];
const SENTIDOS = [['de_paso_entrada', 'Entra'], ['de_paso_salida', 'Sale']];

export function movimientos({ estado, hoy }) {
  const lista = h('div', null);
  const intereses = interesesDe(estado, hoy);
  const pintar = (buscado) => {
    const texto = buscado.trim().toLowerCase();
    const encontrados = estado.movimientos
      .filter((m) => {
        if (!texto && m.estado === 'ignorado') return false;
        const { titulo, detalle } = rotulo(estado, m);
        return `${titulo} ${detalle}`.toLowerCase().includes(texto);
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
    const dias = Map.groupBy(encontrados.slice(0, 100), (m) => m.fecha.slice(0, 10));
    lista.replaceChildren(...[...dias].flatMap(([dia, delDia]) => {
      const gastado = gastoDelDia(estado, encontrados.filter((m) => m.fecha.startsWith(dia)), intereses);
      return [subtitulo(diaCercano(dia, hoy), gastado > 0 && h('span', null, dinero(gastado))), grupo(delDia.map((m) => filaDeMovimiento(estado, m)))];
    }));
    if (!encontrados.length) {
      lista.append(h('p', { class: 'nota' }, texto ? 'Nada coincide con esa búsqueda.' : 'Todavía no hay movimientos. Toca + para anotar el primero.'));
    }
  };
  pintar('');
  return [cabecera('Movimientos'), entrada('buscar', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar', oninput: (e) => pintar(e.target.value) }), lista];
}

function valoresDe(estado, m) {
  const destino = estado.cuentas.find(({ id }) => id === m.destinoId);
  if (m.tipo === 'traslado' && m.montoDestino !== undefined) {
    return destino?.clase === 'credito'
      ? { ...m, monto: m.montoDestino, moneda: m.monedaDestino, montoCuenta: m.monto }
      : { ...m, montoCuenta: m.montoDestino };
  }
  return m;
}

const tipoDe = (datos) => (datos.tipo === 'de_paso' ? datos.sentido : datos.tipo);

function anotadoSinCuenta({ estado, guardar, volver }, m, cabeza) {
  return [
    cabeza,
    grupo(renglon({ ...rotulo(estado, m), valor: dinero(m.monto, m.moneda) })),
    h('p', { class: 'nota' }, 'No movió plata del banco. Si te equivocaste, elimínalo y el préstamo vuelve a como estaba.'),
    botonDeEliminar({ estado, guardar, volver }, m),
  ];
}

const botonDeEliminar = ({ estado, guardar, volver }, m) => accion('Eliminar', async () => {
  if (!confirm('¿Eliminar este movimiento?')) return volver();
  await guardar(borrarMovimiento(estado, m.id));
  volver();
}, 'peligro');

function camposDePrestamo(estado, m) {
  const nuevo = ['presto', 'me_prestan'].includes(m.tipo);
  const abiertas = ['CRC', 'USD'].flatMap((moneda) => deudasPara(estado, { ...m, moneda }))
    .filter((deuda) => deuda.id === m.deudaId || verDeuda(deuda, estado.movimientos, '9999-12-31').saldo > 0);
  const deudaId = selector('deudaId', [...(nuevo ? [['', 'Otra persona']] : []), ...abiertas.map((deuda) => [deuda.id, deuda.persona])], m.deudaId);
  const persona = campo('Nombre', entrada('persona', { value: personaDe(m), placeholder: '¿Quién?' }), { icono: 'note-pencil', color: 'gris' });
  const extra = interruptor('Es un abono extra', 'extra', Boolean(m.extra), { icono: 'coins', color: 'amarillo' });
  return {
    nodo: h('div', { class: 'juntos' }, campo('Préstamo', deudaId, { icono: 'users', color: 'amarillo' }), persona, extra),
    ajustar(visible) {
      this.nodo.hidden = !visible;
      persona.hidden = Boolean(deudaId.value);
      extra.hidden = m.tipo !== 'abono_mio' || !abiertas.find(({ id }) => id === deudaId.value)?.cuota;
    },
  };
}

const tituloNuevo = (tipo, fijo, extra) => {
  if (fijo) return `Pago de ${fijo.nombre}`;
  if (extra) return 'Abono extra';
  return esPrestamo({ tipo }) ? nombreDeTipo(tipo) : 'Nuevo movimiento';
};

export function editor(ctx, { id, destinoId, moneda: monedaInicial, total, tipo, deudaId, extra, fijoId, conApartado }) {
  const { estado, hoy, momento, guardar, volver } = ctx;
  const previo = estado.movimientos.find((m) => m.id === id);
  const fijo = !previo && estado.fijos.find((f) => f.id === fijoId);
  const cabeza = cabeceraHoja(previo ? 'Editar movimiento' : tituloNuevo(tipo, fijo, extra), volver, { icono: 'x', texto: 'Cancelar' });
  if (!estado.cuentas.length) return [cabeza, h('p', { class: 'nota' }, 'Primero agrega una cuenta.'), h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes')];
  if (previo?.origen === 'manual' && !previo.cuentaId) return anotadoSinCuenta(ctx, previo, cabeza);
  const debito = estado.cuentas.find(({ clase }) => clase === 'debito');
  const deuda = estado.deudas.find((d) => d.id === deudaId);
  const pagoAnterior = fijo && estado.movimientos.filter((otro) => otro.fijoId === fijo.id).sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  const deDebito = destinoId || esPrestamo({ tipo });
  const deSusDigitos = estado.cuentas.find(({ ultimos4 }) => previo?.ultimos4 && ultimos4?.includes(previo.ultimos4));
  const m = previo ? { ...valoresDe(estado, previo), cuentaId: previo.cuentaId ?? deSusDigitos?.id } : {
    tipo: destinoId ? 'traslado' : tipo ?? 'gasto',
    cuentaId: deDebito ? debito?.id : pagoAnterior?.cuentaId ?? (estado.cuentas.find((c) => c.id === localStorage.getItem('cuenta')) ?? estado.cuentas[0]).id,
    destinoId, moneda: monedaInicial ?? deuda?.moneda ?? fijo?.moneda ?? 'CRC', monto: total ?? fijo?.monto, fecha: momento(),
    deudaId, extra, descripcion: fijo?.nombre, categoriaId: pagoAnterior?.categoriaId, subtipoId: pagoAnterior?.subtipoId,
  };
  const dePaso = SENTIDOS.some(([valor]) => valor === m.tipo);
  const tipos = dePaso || TIPOS.some(([valor]) => valor === m.tipo) ? TIPOS : [...TIPOS, [m.tipo, nombreDeTipo(m.tipo)]];
  const cuentas = estado.cuentas.map((c) => [c.id, c.nombre]);

  const sentido = segmentos('sentido', SENTIDOS, dePaso ? m.tipo : 'de_paso_entrada');
  const categoria = eleccionDeCategoria(estado, m);
  const destino = campo('Hacia', selector('destinoId', cuentas, m.destinoId), { icono: 'arrows-left-right', color: 'azul' });
  const abono = campo('Abono a tasa cero', selector('planId', [['', 'No'],
    ...estado.planes.map((p) => [p.id, p.comercio || 'Compra a cuotas'])], m.planId), { icono: 'coins', color: 'amarillo' });
  const cobrado = campo('En la otra moneda', monto('montoCuenta', { value: comoTexto(m.montoCuenta), placeholder: '0' }), { icono: 'currency-dollar', color: 'verde' });
  const prestamo = esPrestamo(m) && camposDePrestamo(estado, m);
  const cuotas = campo('Cuotas tasa cero', entrada('cuotas', { inputmode: 'numeric', placeholder: 'No' }), { icono: 'coins', color: 'amarillo' });

  const medir = (form) => form.elements.monto.classList.toggle('larga', form.elements.monto.value.length > 9);
  const ajustar = (form) => {
    medir(form);
    const datos = Object.fromEntries(new FormData(form));
    const cuenta = estado.cuentas.find((c) => c.id === datos.cuentaId);
    const hacia = estado.cuentas.find((c) => c.id === datos.destinoId);
    const traslado = datos.tipo === 'traslado';
    sentido.hidden = datos.tipo !== 'de_paso';
    if (prestamo) prestamo.ajustar(esPrestamo(datos));
    categoria.hidden = !['gasto', 'ingreso'].includes(datos.tipo);
    destino.hidden = !traslado;
    abono.hidden = !traslado || hacia?.clase !== 'credito' || !estado.planes.length;
    cuotas.hidden = datos.tipo !== 'gasto' || cuenta?.clase !== 'credito' || (Boolean(previo) && previo.estado !== 'por_revisar');
    const falta = cuenta?.clase === 'debito' && datos.moneda !== cuenta.moneda ? cuenta.moneda
      : traslado && hacia?.clase === 'debito' && hacia.moneda !== datos.moneda ? hacia.moneda : null;
    cobrado.hidden = !falta;
    if (falta) cobrado.querySelector('.etiqueta').textContent = `¿Cuánto fue en ${falta === 'CRC' ? 'colones' : 'dólares'}?`;
  };

  const form = formulario('Guardar', async (datos) => {
    let cambios = movimientoDesde(estado, {
      ...datos,
      tipo: tipoDe(datos),
      id: previo?.id,
      monto: leerMonto(datos.monto),
      montoCuenta: !cobrado.hidden && datos.montoCuenta?.trim() ? leerMonto(datos.montoCuenta) : undefined,
      categoriaId: categoria.hidden ? undefined : datos.categoriaId,
      subtipoId: categoria.hidden ? undefined : datos.subtipoId,
      destinoId: destino.hidden ? undefined : datos.destinoId,
      planId: abono.hidden ? undefined : datos.planId || undefined,
      cuotas: cuotas.hidden ? 0 : Number(datos.cuotas || 0),
    }, hoy);
    const [nuevo] = cambios.movimientos;
    if (esPrestamo(nuevo)) cambios = prestamoDesde(estado, nuevo, datos);
    if (fijo) cambios = { ...cambios, ...pagarFijo(estado, fijo, nuevo, conApartado) };
    localStorage.setItem('cuenta', datos.cuentaId);
    await guardar(cambios);
    volver();
  },
  !previo && (prestamo || fijo) ? h('input', { type: 'hidden', name: 'tipo', value: m.tipo }) : segmentos('tipo', tipos, dePaso ? 'de_paso' : m.tipo),
  sentido,
  monto('monto', { class: 'gigante', value: comoTexto(m.monto), required: true, autofocus: !previo, placeholder: '0', 'aria-label': 'Monto' }),
  segmentos('moneda', [['CRC', '₡'], ['USD', '$']], m.moneda, 'monedas'),
  categoria,
  grupo(
    campo('Cuenta', selector('cuentaId', cuentas, m.cuentaId), { icono: 'credit-card', color: 'azul' }),
    destino, abono, prestamo && prestamo.nodo, cobrado, cuotas,
    campo('Fecha', entrada('fecha', { type: 'datetime-local', value: m.fecha, required: true }), { icono: 'calendar-blank', color: 'menta', hoy }),
    campo('Descripción', entrada('descripcion', { value: m.descripcion ?? '', placeholder: 'Opcional' }), { icono: 'note-pencil', color: 'gris' })));

  form.addEventListener('input', () => medir(form));
  form.addEventListener('change', () => ajustar(form));
  ajustar(form);

  return [
    cabeza,
    form,
    previo && botonDeEliminar(ctx, previo),
  ];
}
