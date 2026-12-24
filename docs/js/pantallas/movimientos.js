import { borrarMovimiento, categoriasDe, leerMonto, movimientoDesde } from '../registro.js';
import {
  accion, cabecera, cabeceraHoja, campo, comoTexto, diaCercano, dinero, entrada, fichas, formulario, grupo, h, monto, rueda, segmentos, selector, subtitulo,
} from '../ui.js';
import { filaDeMovimiento, gastoDelDia, iconoDeCategoria, nombreDeTipo, rotulo } from './comunes.js';

const TIPOS = [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['traslado', 'Traslado'], ['de_paso', 'De paso']];
const SENTIDOS = [['de_paso_entrada', 'Entra'], ['de_paso_salida', 'Sale']];

export function movimientos({ estado, hoy }) {
  const lista = h('div', null);
  const pintar = (buscado) => {
    const texto = buscado.trim().toLowerCase();
    const encontrados = estado.movimientos
      .filter((m) => {
        const { titulo, detalle } = rotulo(estado, m);
        return `${titulo} ${detalle}`.toLowerCase().includes(texto);
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
    const dias = Map.groupBy(encontrados.slice(0, 100), (m) => m.fecha.slice(0, 10));
    lista.replaceChildren(...[...dias].flatMap(([dia, delDia]) => {
      const gastado = gastoDelDia(estado, encontrados.filter((m) => m.fecha.startsWith(dia)));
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

export function editor(ctx, { id, destinoId, moneda: monedaInicial, total }) {
  const { estado, hoy, momento, guardar, volver } = ctx;
  const previo = estado.movimientos.find((m) => m.id === id);
  const cabeza = cabeceraHoja(previo ? 'Editar movimiento' : 'Nuevo movimiento', volver, { icono: 'x', texto: 'Cancelar' });
  if (!estado.cuentas.length) return [cabeza, h('p', { class: 'nota' }, 'Primero agrega una cuenta.'), h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes')];
  const debito = estado.cuentas.find(({ clase }) => clase === 'debito');
  const m = previo ? valoresDe(estado, previo) : {
    tipo: destinoId ? 'traslado' : 'gasto',
    cuentaId: destinoId ? debito?.id : (estado.cuentas.find((c) => c.id === localStorage.getItem('cuenta')) ?? estado.cuentas[0]).id,
    destinoId, moneda: monedaInicial ?? 'CRC', monto: total, fecha: momento(),
  };
  const categorias = categoriasDe(estado.categorias);
  const dePaso = SENTIDOS.some(([valor]) => valor === m.tipo);
  const tipos = dePaso || TIPOS.some(([valor]) => valor === m.tipo) ? TIPOS : [...TIPOS, [m.tipo, nombreDeTipo(m.tipo)]];
  const cuentas = estado.cuentas.map((c) => [c.id, c.nombre]);

  const subtipos = h('div', null);
  const pintarSubtipos = (categoriaId, elegido) => {
    const opciones = categorias.find((c) => c.id === categoriaId)?.subtipos.map((s) => [s.id, s.nombre]) ?? [];
    subtipos.replaceChildren(...(opciones.length ? [fichas('subtipoId', opciones, elegido)] : []));
  };
  pintarSubtipos(m.categoriaId, m.subtipoId);

  const sentido = segmentos('sentido', SENTIDOS, dePaso ? m.tipo : 'de_paso_entrada');
  const categoria = h('div', null, rueda('categoriaId', categorias.map((c) => [c.id, c.nombre, ...iconoDeCategoria(c.id)]), m.categoriaId), subtipos);
  const destino = campo('Hacia', selector('destinoId', cuentas, m.destinoId), { icono: 'arrows-left-right', color: 'azul' });
  const abono = campo('Abono a tasa cero', selector('planId', [['', 'No'],
    ...estado.planes.map((p) => [p.id, p.comercio || 'Compra a cuotas'])], m.planId), { icono: 'coins', color: 'amarillo' });
  const cobrado = campo('En la otra moneda', monto('montoCuenta', { value: comoTexto(m.montoCuenta), placeholder: '0' }), { icono: 'currency-dollar', color: 'verde' });
  const cuotas = campo('Cuotas tasa cero', entrada('cuotas', { inputmode: 'numeric', placeholder: 'No' }), { icono: 'coins', color: 'amarillo' });

  const medir = (form) => form.elements.monto.classList.toggle('larga', form.elements.monto.value.length > 9);
  const ajustar = (form) => {
    medir(form);
    const datos = Object.fromEntries(new FormData(form));
    const cuenta = estado.cuentas.find((c) => c.id === datos.cuentaId);
    const hacia = estado.cuentas.find((c) => c.id === datos.destinoId);
    const traslado = datos.tipo === 'traslado';
    sentido.hidden = datos.tipo !== 'de_paso';
    categoria.hidden = !['gasto', 'ingreso'].includes(datos.tipo);
    destino.hidden = !traslado;
    abono.hidden = !traslado || hacia?.clase !== 'credito' || !estado.planes.length;
    cuotas.hidden = datos.tipo !== 'gasto' || cuenta?.clase !== 'credito' || Boolean(previo);
    const falta = cuenta?.clase === 'debito' && datos.moneda !== cuenta.moneda ? cuenta.moneda
      : traslado && hacia?.clase === 'debito' && hacia.moneda !== datos.moneda ? hacia.moneda : null;
    cobrado.hidden = !falta;
    if (falta) cobrado.querySelector('.etiqueta').textContent = `¿Cuánto fue en ${falta === 'CRC' ? 'colones' : 'dólares'}?`;
  };

  const form = formulario('Guardar', async (datos) => {
    const cambios = movimientoDesde(estado, {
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
    localStorage.setItem('cuenta', datos.cuentaId);
    await guardar(cambios);
    volver();
  },
  segmentos('tipo', tipos, dePaso ? 'de_paso' : m.tipo),
  sentido,
  monto('monto', { class: 'gigante', value: comoTexto(m.monto), required: true, autofocus: !previo, placeholder: '0', 'aria-label': 'Monto' }),
  segmentos('moneda', [['CRC', '₡'], ['USD', '$']], m.moneda, 'monedas'),
  categoria,
  grupo(
    campo('Cuenta', selector('cuentaId', cuentas, m.cuentaId), { icono: 'credit-card', color: 'azul' }),
    destino, abono, cobrado, cuotas,
    campo('Fecha', entrada('fecha', { type: 'datetime-local', value: m.fecha, required: true }), { icono: 'calendar-blank', color: 'menta', hoy }),
    campo('Descripción', entrada('descripcion', { value: m.descripcion ?? '', placeholder: 'Opcional' }), { icono: 'note-pencil', color: 'gris' })));

  form.addEventListener('input', () => medir(form));
  form.addEventListener('change', (evento) => {
    if (evento.target.name === 'categoriaId') pintarSubtipos(evento.target.value);
    ajustar(form);
  });
  ajustar(form);

  return [
    cabeza,
    form,
    previo && accion('Eliminar', async () => {
      if (!confirm('¿Eliminar este movimiento?')) return volver();
      await guardar(borrarMovimiento(estado, previo.id));
      volver();
    }, 'peligro'),
  ];
}
