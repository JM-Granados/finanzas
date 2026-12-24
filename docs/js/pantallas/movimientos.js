import { borrarMovimiento, categoriasDe, leerMonto, movimientoDesde } from '../registro.js';
import { accion, campo, comoTexto, dinero, entrada, fecha, fichas, formulario, h, monto, selector } from '../ui.js';

const TIPOS = [
  ['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['traslado', 'Traslado o pago de tarjeta'],
  ['de_paso_entrada', 'De paso: entra'], ['de_paso_salida', 'De paso: sale'],
];
const ENTRAN = ['ingreso', 'de_paso_entrada', 'me_prestan', 'abono_recibido', 'ajuste_mas'];

function nombreDe(estado, m) {
  const categoria = categoriasDe(estado.categorias).find(({ id }) => id === m.categoriaId);
  const subtipo = categoria?.subtipos.find(({ id }) => id === m.subtipoId);
  return [categoria?.nombre, subtipo?.nombre].filter(Boolean).join(' / ')
    || (m.tipo.startsWith('ajuste') ? 'Ajuste' : TIPOS.find(([valor]) => valor === m.tipo)?.[1] ?? m.tipo);
}

export function movimientos({ estado }) {
  const lista = h('div', null);
  const pintar = (buscado) => {
    const texto = buscado.trim().toLowerCase();
    const filas = estado.movimientos
      .map((m) => ({ m, titulo: nombreDe(estado, m), detalle: [m.comercio, m.descripcion].filter(Boolean).join(' · ') }))
      .filter(({ titulo, detalle }) => `${titulo} ${detalle}`.toLowerCase().includes(texto))
      .sort((a, b) => b.m.fecha.localeCompare(a.m.fecha))
      .slice(0, 100);
    lista.replaceChildren(...(filas.length ? filas.map(({ m, titulo, detalle }) => h('a', { class: 'tarjeta', href: `#editar/${m.id}` },
      h('div', { class: 'fila' }, h('span', null, titulo),
        h('strong', null, `${ENTRAN.includes(m.tipo) ? '+' : ''}${dinero(m.monto, m.moneda)}`)),
      h('p', { class: 'suave' }, [fecha(m.fecha), estado.cuentas.find(({ id }) => id === m.cuentaId)?.nombre, detalle,
        m.estado === 'por_revisar' && 'por revisar', m.estado === 'ignorado' && 'ignorado'].filter(Boolean).join(' · '))))
      : [h('p', { class: 'suave' }, 'Todavía no hay movimientos.')]));
  };
  pintar('');
  return [h('h1', null, 'Movimientos'), entrada('buscar', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar', oninput: (e) => pintar(e.target.value) }), lista];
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

export function editor(ctx, { id, destinoId, moneda: monedaInicial, total }) {
  const { estado, hoy, momento, guardar, volver } = ctx;
  if (!estado.cuentas.length) return [h('p', null, 'Primero agrega una cuenta.'), h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes')];
  const previo = estado.movimientos.find((m) => m.id === id);
  const debito = estado.cuentas.find(({ clase }) => clase === 'debito');
  const m = previo ? valoresDe(estado, previo) : {
    tipo: destinoId ? 'traslado' : 'gasto',
    cuentaId: destinoId ? debito?.id : (estado.cuentas.find((c) => c.id === localStorage.getItem('cuenta')) ?? estado.cuentas[0]).id,
    destinoId, moneda: monedaInicial ?? 'CRC', monto: total, fecha: momento(),
  };
  const categorias = categoriasDe(estado.categorias);
  const tipos = TIPOS.some(([valor]) => valor === m.tipo) ? TIPOS : [...TIPOS, [m.tipo, nombreDe(estado, m)]];

  const subtipos = h('div', null);
  const pintarSubtipos = (categoriaId, elegido) => {
    const opciones = categorias.find((c) => c.id === categoriaId)?.subtipos.map((s) => [s.id, s.nombre]) ?? [];
    subtipos.replaceChildren(...(opciones.length ? [fichas('subtipoId', opciones, elegido)] : []));
  };
  pintarSubtipos(m.categoriaId, m.subtipoId);

  const categoria = h('div', null, fichas('categoriaId', categorias.map((c) => [c.id, c.nombre]), m.categoriaId), subtipos);
  const destino = campo('Hacia', selector('destinoId', estado.cuentas.map((c) => [c.id, c.nombre]), m.destinoId));
  const abono = campo('Abono extra a tasa cero', selector('planId', [['', 'No, es el pago normal'],
    ...estado.planes.map((p) => [p.id, p.comercio || 'Compra a cuotas'])], m.planId));
  const cobrado = campo('Monto en la otra moneda', monto('montoCuenta', { value: comoTexto(m.montoCuenta) }));
  const cuotas = campo('Cuotas tasa cero (vacío si es de contado)', entrada('cuotas', { inputmode: 'numeric' }));

  const ajustar = (form) => {
    const datos = Object.fromEntries(new FormData(form));
    const cuenta = estado.cuentas.find((c) => c.id === datos.cuentaId);
    const hacia = estado.cuentas.find((c) => c.id === datos.destinoId);
    const traslado = datos.tipo === 'traslado';
    categoria.hidden = !['gasto', 'ingreso'].includes(datos.tipo);
    destino.hidden = !traslado;
    abono.hidden = !traslado || hacia?.clase !== 'credito' || !estado.planes.length;
    cuotas.hidden = datos.tipo !== 'gasto' || cuenta?.clase !== 'credito' || Boolean(previo);
    const falta = cuenta?.clase === 'debito' && datos.moneda !== cuenta.moneda ? cuenta.moneda
      : traslado && hacia?.clase === 'debito' && hacia.moneda !== datos.moneda ? hacia.moneda : null;
    cobrado.hidden = !falta;
    if (falta) cobrado.firstChild.textContent = `¿Cuánto fue en ${falta === 'CRC' ? 'colones' : 'dólares'}?`;
  };

  const form = formulario('Guardar', async (datos) => {
    const cambios = movimientoDesde(estado, {
      ...datos,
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
  campo('Qué es', selector('tipo', tipos, m.tipo)),
  campo('Monto', monto('monto', { value: comoTexto(m.monto), required: true, autofocus: !previo })),
  fichas('moneda', [['CRC', '₡ Colones'], ['USD', '$ Dólares']], m.moneda),
  campo('Cuenta', selector('cuentaId', estado.cuentas.map((c) => [c.id, c.nombre]), m.cuentaId)),
  categoria, destino, abono, cobrado, cuotas,
  campo('Descripción (opcional)', entrada('descripcion', { value: m.descripcion ?? '' })),
  campo('Fecha', entrada('fecha', { type: 'datetime-local', value: m.fecha, required: true })));

  form.addEventListener('change', (evento) => {
    if (evento.target.name === 'categoriaId') pintarSubtipos(evento.target.value);
    ajustar(form);
  });
  ajustar(form);

  return [
    h('h1', null, previo ? 'Editar' : 'Nuevo movimiento'),
    form,
    previo && accion('Eliminar', async () => {
      if (!confirm('¿Eliminar este movimiento?')) return volver();
      await guardar(borrarMovimiento(estado, previo.id));
      volver();
    }, 'peligro'),
  ];
}
