import { categoriaDeFijo, deudasPara, esPrestamo, faltaDe, verDeuda } from '../deudas.js';
import { alDia } from '../eventos.js';
import { partesDe } from '../movimientos.js';
import { periodosDe } from '../periodos.js';
import { borrarMovimiento, categoriasDe, leerMonto, movimientoDesde, pagarFijo, prestamoDesde } from '../registro.js';
import { personaDe, sePuedeDividir } from '../revision.js';
import {
  accion, cabecera, cabeceraHoja, campo, comoTexto, diaCercano, dinero, enlace, entrada, formulario, grupo, h, interruptor, monto, plegable, renglon, segmentos, selector, SIMBOLOS, subtitulo, total,
} from '../ui.js';
import {
  eleccionDeCategoria, eleccionDeFuente, eleccionDeGasto, filaDeMovimiento, gastoDelDia, importe, ingresoDe, loQueLleva, modoDePeriodo, nombreDePeriodo, nombreDeTipo, rotulo,
} from './comunes.js';

const TIPOS = [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['traslado', 'Traspaso'], ['de_paso', 'De paso']];
const SENTIDOS = [['de_paso_entrada', 'Entra'], ['de_paso_salida', 'Sale']];

const PAGINA = 100;
const SIN_FILTROS = { buscar: '', periodo: '', categoria: '', cuenta: '', limite: PAGINA };
let vista = SIN_FILTROS;

export function movimientos({ estado, hoy, pintar: repintar }, cuentaId) {
  if (cuentaId) {
    vista = { ...SIN_FILTROS, cuenta: cuentaId };
    history.replaceState(null, '', '#movimientos');
  }
  const lista = h('div', null);
  const modo = modoDePeriodo();
  const periodos = periodosDe(estado, modo, hoy).reverse();
  const opciones = {
    periodo: periodos.map((periodo) => [periodo.id, nombreDePeriodo(modo, periodo)]),
    categoria: categoriasDe(estado.categorias).map(({ id, nombre }) => [id, nombre]),
    cuenta: estado.cuentas.map(({ id, nombre }) => [id, nombre]),
  };
  const elegida = (cual) => opciones[cual].find(([id]) => id === vista[cual]);

  const enCategoria = (m, categoria) => partesDe(m).filter(({ categoriaId }) => categoriaId === categoria);

  const pintar = () => {
    const texto = vista.buscar.trim().toLowerCase();
    const periodo = elegida('periodo') && periodos.find(({ id }) => id === vista.periodo);
    const [categoria] = elegida('categoria') ?? [];
    const [cuenta] = elegida('cuenta') ?? [];
    const suya = estado.cuentas.find(({ id }) => id === cuenta);
    const filtrado = [periodo, categoria, cuenta].some(Boolean);
    const encontrados = estado.movimientos
      .filter((m) => {
        if (!texto && m.estado === 'ignorado') return false;
        const dia = m.quincena ?? m.fecha.slice(0, 10);
        if (periodo && (dia < periodo.desde || dia > periodo.hasta)) return false;
        if (cuenta && m.cuentaId !== cuenta && m.destinoId !== cuenta) return false;
        if (categoria && !enCategoria(m, categoria).length) return false;
        return !texto || (m.partes ? [m, ...partesDe(m)] : [m]).some((parte) => {
          const { titulo, detalle } = rotulo(estado, parte);
          return `${titulo} ${detalle}`.toLowerCase().includes(texto);
        });
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
    const dias = Map.groupBy(encontrados.slice(0, vista.limite), (m) => m.fecha.slice(0, 10));
    const faltan = encontrados.length - vista.limite;
    const totales = [['Gastos', gastoDelDia(estado, encontrados, categoria), ''], ['Ingresos', ingresoDe(estado, encontrados, categoria), 'entra']].filter(([, suma]) => suma > 0);
    filtros.querySelector('summary small').textContent = ['periodo', 'categoria', 'cuenta'].map((cual) => elegida(cual)?.[1]).filter(Boolean).join(' · ') || 'Por fechas, categoría o cuenta';
    quitar.hidden = !filtrado;
    lista.replaceChildren(...[
      (filtrado || texto) && encontrados.length > 0 && [
        subtitulo(encontrados.length === 1 ? '1 movimiento' : `${encontrados.length} movimientos`),
        totales.length > 0 && grupo(totales.map(([titulo, suma, clase]) => renglon({ titulo, valor: total(suma), clase }))),
      ],
      [...dias].map(([dia, delDia]) => {
        const gastado = gastoDelDia(estado, encontrados.filter((m) => m.fecha.startsWith(dia)), categoria);
        return [
          subtitulo(diaCercano(dia, hoy), gastado > 0 && h('span', null, total(gastado))),
          grupo(delDia.flatMap((m) => (categoria ? enCategoria(m, categoria) : [m])).map((m) => filaDeMovimiento(estado, m, suya))),
        ];
      }),
      faltan > 0 && accion(`Mostrar más (quedan ${faltan})`, () => cambiar({ limite: vista.limite + PAGINA })),
      !encontrados.length && h('p', { class: 'nota' }, filtrado || texto ? 'Nada coincide con lo que buscas.' : 'Todavía no hay movimientos. Toca + para anotar el primero.'),
    ].flat(Infinity).filter(Boolean));
  };
  const cambiar = (cambios) => {
    vista = { ...vista, limite: PAGINA, ...cambios };
    pintar();
  };

  const elegir = (etiqueta, cual, todo, aspecto) => campo(etiqueta, selector(cual, [['', todo], ...opciones[cual]], elegida(cual)?.[0], {
    onchange: ({ target }) => cambiar({ [cual]: target.value }),
  }), aspecto);
  const quitar = accion('Quitar filtros', () => {
    vista = { ...SIN_FILTROS, buscar: vista.buscar };
    repintar();
  });
  const filtros = plegable({ icono: 'list-bullets', color: 'azul', titulo: 'Filtrar', detalle: ' ' },
    grupo(
      elegir('Fechas', 'periodo', 'Todas', { icono: 'calendar-blank', color: 'menta' }),
      elegir('Categoría', 'categoria', 'Todas', { icono: 'tag', color: 'morado' }),
      elegir('Cuenta', 'cuenta', 'Todas', { icono: 'credit-card', color: 'azul' })),
    quitar);
  pintar();
  return [
    cabecera('Movimientos'),
    entrada('buscar', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar', value: vista.buscar, oninput: ({ target }) => cambiar({ buscar: target.value }) }),
    grupo(filtros),
    lista,
  ];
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
    grupo(renglon({ ...rotulo(estado, m), ...importe(m) })),
    h('p', { class: 'nota' }, 'No movió plata del banco. Si te equivocaste, elimínalo y el préstamo vuelve a como estaba.'),
    botonDeEliminar({ estado, guardar, volver }, m),
  ];
}

const botonDeEliminar = ({ estado, guardar, volver }, m) => accion('Eliminar', async () => {
  if (!confirm('¿Eliminar este movimiento?')) return;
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

const loDeCadaParte = (estado, { partes, moneda }) => partes.map((parte) => `${dinero(parte.monto, moneda)} ${rotulo(estado, parte).titulo}`).join(', ');

const tituloNuevo = (tipo, fijo, extra) => {
  if (fijo) return `Pago de ${fijo.nombre}`;
  if (extra) return 'Abono extra';
  return esPrestamo({ tipo }) ? nombreDeTipo(tipo) : 'Nuevo movimiento';
};

export function editor(ctx, { id, titulo, cuentaId, destinoId, moneda: monedaInicial, total: montoInicial, dia, tipo, deudaId, extra, fijoId, conApartado }) {
  const { estado, hoy, momento, guardar, volver } = ctx;
  const previo = estado.movimientos.find((m) => m.id === id);
  const guardado = !previo && estado.fijos.find((f) => f.id === fijoId);
  const apartado = conApartado && estado.apartados.find((suyo) => suyo.fijoId === fijoId && suyo.estado === 'activo');
  const fijo = guardado && (apartado ? { ...guardado, monto: apartado.monto } : alDia(estado, guardado, hoy));
  const cabeza = cabeceraHoja(previo ? 'Editar movimiento' : titulo ?? tituloNuevo(tipo, fijo, extra), volver, { icono: 'x', texto: 'Cancelar' });
  const enUso = estado.cuentas.filter(({ terminado }) => !terminado);
  if (!enUso.length && !previo?.cuentaId) return [cabeza, h('p', { class: 'nota' }, 'Primero agrega una cuenta.'), h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes')];
  if (previo?.origen === 'manual' && !previo.cuentaId) return anotadoSinCuenta(ctx, previo, cabeza);
  const debito = enUso.find(({ clase }) => clase === 'debito');
  const deuda = estado.deudas.find((d) => d.id === deudaId);
  const pagoAnterior = fijo && estado.movimientos.filter((otro) => otro.fijoId === fijo.id).sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  const deDebito = destinoId || esPrestamo({ tipo });
  const deSusDigitos = enUso.find(({ ultimos4 }) => previo?.ultimos4 && ultimos4?.includes(previo.ultimos4));
  const m = previo ? { ...valoresDe(estado, previo), cuentaId: previo.cuentaId ?? deSusDigitos?.id } : {
    tipo: destinoId ? 'traslado' : tipo ?? 'gasto',
    cuentaId: cuentaId ?? (deDebito ? debito?.id : (enUso.find(({ id: suya }) => suya === pagoAnterior?.cuentaId) ?? enUso.find(({ id: suya }) => suya === localStorage.getItem('cuenta')) ?? enUso.find(({ clase }) => clase !== 'ahorro') ?? enUso[0]).id),
    destinoId, moneda: monedaInicial ?? deuda?.moneda ?? fijo?.moneda ?? 'CRC', monto: montoInicial ?? (fijo ? faltaDe(fijo) : undefined), fecha: dia && dia !== hoy ? `${dia}T23:59` : momento(),
    deudaId, extra, descripcion: fijo?.nombre, ...(fijo && categoriaDeFijo(fijo, estado.movimientos)),
  };
  const dePaso = SENTIDOS.some(([valor]) => valor === m.tipo);
  const tipos = dePaso || TIPOS.some(([valor]) => valor === m.tipo) ? TIPOS : [...TIPOS, [m.tipo, nombreDeTipo(m.tipo)]];
  const cuentas = estado.cuentas.filter(({ id: suya, terminado }) => !terminado || [m.cuentaId, m.destinoId].includes(suya)).map((c) => [c.id, c.nombre]);

  const sentido = segmentos('sentido', SENTIDOS, dePaso ? m.tipo : 'de_paso_entrada');
  const categoria = eleccionDeCategoria(estado, m);
  const gasto = previo && eleccionDeGasto(estado, m, 'Ninguno');
  const destino = campo('Hacia', selector('destinoId', cuentas, m.destinoId), { icono: 'arrows-left-right', color: 'azul' });
  const fuente = !fijo && !m.partes && (!m.fijoId || m.apartadoId) && eleccionDeFuente(estado, hoy, m);
  const porDecidir = !previo || previo.estado === 'por_revisar';
  const abono = h('div', { class: 'juntos' });
  let tarjetaDelAbono;
  const ofrecerPlanes = (tarjeta) => {
    if (tarjeta === tarjetaDelAbono) return;
    tarjetaDelAbono = tarjeta;
    const suyos = estado.planes.filter((plan) => plan.cuentaId === tarjeta).map((plan) => [plan.id, plan.comercio || 'Compra a cuotas']);
    const elegido = m.tipo === 'traslado' && suyos.some(([suyo]) => suyo === m.planId) ? m.planId : '';
    abono.replaceChildren(...(suyos.length ? [campo('Abono a tasa cero', selector('planId', [['', 'No'], ...suyos], elegido), { icono: 'coins', color: 'amarillo' })] : []));
  };
  const cobrado = campo('En la otra moneda', monto('montoCuenta', { value: comoTexto(m.montoCuenta), placeholder: '0' }), { icono: 'currency-dollar', color: 'verde' });
  const prestamo = esPrestamo(m) && camposDePrestamo(estado, m);
  const cuotas = campo('Cuotas tasa cero', entrada('cuotas', { inputmode: 'numeric', placeholder: 'No' }), { icono: 'coins', color: 'amarillo' });

  const devuelveA = (datos) => (gasto && !gasto.nodo.hidden && datos.devuelveId) || undefined;
  const medir = (form) => form.elements.monto.classList.toggle('larga', form.elements.monto.value.length > 9);
  const ajustar = (form) => {
    medir(form);
    const datos = Object.fromEntries(new FormData(form));
    const cuenta = estado.cuentas.find((c) => c.id === datos.cuentaId);
    const hacia = estado.cuentas.find((c) => c.id === datos.destinoId);
    const traslado = datos.tipo === 'traslado';
    sentido.hidden = datos.tipo !== 'de_paso';
    if (prestamo) prestamo.ajustar(esPrestamo(datos));
    if (gasto) gasto.nodo.hidden = datos.tipo !== 'ingreso' || !gasto.gastos.length || Boolean(m.partes);
    categoria.ajustar({ ...datos, ...((m.partes || devuelveA(datos)) && { tipo: undefined }) });
    destino.hidden = !traslado;
    ofrecerPlanes(datos.destinoId);
    abono.hidden = !traslado;
    if (fuente) fuente.ajustar(datos.tipo === 'gasto');
    cuotas.hidden = datos.tipo !== 'gasto' || cuenta?.clase !== 'credito' || Boolean(m.partes || (previo?.tipo === 'gasto' && previo.planId));
    const conSaldo = (una) => una && una.clase !== 'credito';
    const falta = conSaldo(cuenta) && datos.moneda !== cuenta.moneda ? cuenta.moneda
      : traslado && conSaldo(hacia) && hacia.moneda !== datos.moneda ? hacia.moneda : null;
    const enTarjeta = datos.tipo === 'gasto' && cuenta?.clase === 'credito' && datos.moneda === 'USD' && !(previo?.tipo === 'gasto' && previo.planId) && !(!cuotas.hidden && Number(datos.cuotas));
    cobrado.hidden = !falta && !enTarjeta;
    cobrado.querySelector('.etiqueta').textContent = falta ? `¿Cuánto fue en ${falta === 'CRC' ? 'colones' : 'dólares'}?` : 'Cobrada en colones';
    form.elements.montoCuenta.placeholder = falta ? '0' : fijo?.enColones ? 'Automático' : 'No';
  };

  const form = formulario('Guardar', async (datos) => {
    let cambios = movimientoDesde(estado, {
      ...datos,
      tipo: tipoDe(datos),
      id: previo?.id,
      monto: leerMonto(datos.monto),
      devuelveId: devuelveA(datos),
      montoCuenta: !cobrado.hidden && datos.montoCuenta?.trim() ? leerMonto(datos.montoCuenta) : undefined,
      categoriaId: categoria.nodo.hidden ? undefined : datos.categoriaId,
      subtipoId: categoria.nodo.hidden ? undefined : datos.subtipoId,
      destinoId: destino.hidden ? undefined : datos.destinoId,
      planId: abono.hidden ? undefined : datos.planId || undefined,
      cuotas: cuotas.hidden ? 0 : Number(datos.cuotas || 0),
    }, hoy);
    const [nuevo] = cambios.movimientos;
    if (esPrestamo(nuevo)) cambios = prestamoDesde(estado, nuevo, datos);
    if (fijo) cambios = { ...cambios, ...pagarFijo(estado, fijo, nuevo, conApartado) };
    if (estado.cuentas.find((c) => c.id === datos.cuentaId).clase !== 'ahorro') localStorage.setItem('cuenta', datos.cuentaId);
    await guardar(cambios);
    volver();
  },
  m.partes || (!previo && (prestamo || fijo)) ? h('input', { type: 'hidden', name: 'tipo', value: m.tipo }) : segmentos('tipo', tipos, dePaso ? 'de_paso' : m.tipo),
  sentido,
  monto('monto', { class: 'gigante', value: comoTexto(m.monto), required: true, autofocus: !previo, placeholder: '0', 'aria-label': 'Monto' }),
  segmentos('moneda', SIMBOLOS, m.moneda, 'monedas'),
  fijo && loQueLleva(fijo) && h('p', { class: 'nota' }, `De ${fijo.nombre} ${loQueLleva(fijo)}. Esto es lo que falta.`),
  categoria.nodo,
  fuente && fuente.nodo,
  gasto && gasto.nodo,
  m.partes && grupo(renglon({ icono: 'scissors', color: 'morado', titulo: `Dividido en ${m.partes.length} partes`, detalle: loDeCadaParte(estado, m), href: `#dividir/${m.id}` })),
  grupo(
    campo('Cuenta', selector('cuentaId', cuentas, m.cuentaId), { icono: 'credit-card', color: 'azul' }),
    destino, abono, prestamo && prestamo.nodo, cobrado, cuotas,
    campo('Fecha', entrada('fecha', { type: 'datetime-local', value: m.fecha, required: true }), { icono: 'calendar-blank', color: 'menta', hoy }),
    campo('Descripción', entrada('descripcion', { value: m.descripcion ?? '', placeholder: 'Opcional' }), { icono: 'note-pencil', color: 'gris' })));

  form.addEventListener('input', () => medir(form));
  form.addEventListener('change', ({ target }) => {
    if (fuente && porDecidir && ['categoriaId', 'subtipoId'].includes(target.name)) fuente.proponer(Object.fromEntries(new FormData(form)));
    ajustar(form);
  });
  ajustar(form);

  return [
    cabeza,
    form,
    previo && !m.partes && sePuedeDividir(estado, previo) && enlace('Dividir en partes', `#dividir/${m.id}`),
    previo && botonDeEliminar(ctx, previo),
  ];
}
