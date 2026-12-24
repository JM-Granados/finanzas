import { guardarConexion, leerConexion, llamar, validarConexion } from '../datos.js';
import { categoriaDesde, categoriasDe, cuentaDesde, leerMonto, planDesde } from '../registro.js';
import { accion, campo, comoTexto, dinero, entrada, fila, formulario, h, monto, selector } from '../ui.js';

const MONEDAS = [['CRC', 'Colones'], ['USD', 'Dólares']];
const plegable = (titulo, ...hijos) => h('details', { class: 'tarjeta' }, h('summary', null, titulo), hijos);

export function ajustes(ctx) {
  const { estado, hoy, momento, guardar, sincronizarAhora, pintar } = ctx;
  const tarjetas = estado.cuentas.filter(({ clase }) => clase === 'credito');
  const { config } = estado;

  return [
    h('h1', null, 'Ajustes'),
    h('h2', null, 'Cuentas y tarjetas'),
    estado.cuentas.map((c) => plegable(c.nombre, formCuenta(ctx, c))),
    plegable('+ Cuenta o tarjeta', formCuenta(ctx)),
    h('h2', null, 'Compras a tasa cero'),
    estado.planes.map((p) => h('div', { class: 'tarjeta' },
      fila(p.comercio || 'Compra a cuotas', dinero(p.total, p.moneda)),
      h('p', { class: 'suave' }, `${p.plazo} cuotas, ${p.cuotasPagadas} pagadas antes de usar la app`),
      !estado.movimientos.some(({ planId }) => planId === p.id) && accion('Eliminar', () => guardar({ planes: [{ ...p, borrado: true }] }), 'peligro'))),
    tarjetas.length > 0 && plegable('+ Compra que ya estaba a cuotas', formulario('Agregar', async (datos) => {
      await guardar({ planes: [planDesde(datos, tarjetas.find(({ id }) => id === datos.cuentaId), hoy)] });
      pintar();
    },
    campo('Tarjeta', selector('cuentaId', tarjetas.map((t) => [t.id, t.nombre]))),
    campo('Comercio', entrada('comercio')),
    campo('Total de la compra', monto('total', { required: true })),
    campo('Moneda', selector('moneda', MONEDAS)),
    campo('Número de cuotas', entrada('plazo', { inputmode: 'numeric', required: true })),
    campo('Cuotas que ya pagaste', entrada('pagadas', { inputmode: 'numeric', value: '0' })),
    campo('La próxima cuota se cobra en', selector('proximo', [['abierto', 'El corte abierto'], ['cerrado', 'El corte que ya cerró']])))),
    h('h2', null, 'Quincena y dólar'),
    formulario('Guardar', async (datos) => {
      const feriados = datos.feriados.split(/[\s,]+/).filter(Boolean);
      if (feriados.some((d) => !/^(\d{4}-)?\d{2}-\d{2}$/.test(d))) throw new Error('Los feriados van como 12-25 o 2027-03-25.');
      const nuevo = { ...config, id: 'config', feriados };
      if (datos.quincena.trim()) {
        const cuenta = estado.cuentas.find(({ id }) => id === datos.cuentaId);
        if (!cuenta) throw new Error('Primero agrega una cuenta de débito.');
        nuevo.quincena = { monto: leerMonto(datos.quincena), moneda: cuenta.moneda, cuentaId: cuenta.id };
      }
      if (datos.tasa.trim()) nuevo.tasaRef = leerMonto(datos.tasa) / 100;
      await guardar({ config: [nuevo] });
      return 'Guardado.';
    },
    campo('Monto de la quincena', monto('quincena', { value: comoTexto(config.quincena?.monto) })),
    campo('Entra a la cuenta', selector('cuentaId', estado.cuentas.filter(({ clase }) => clase === 'debito').map((c) => [c.id, c.nombre]), config.quincena?.cuentaId)),
    campo('Tipo de cambio del dólar', monto('tasa', { value: config.tasaRef ?? '' })),
    campo('Feriados sin pago (mes-día)', h('textarea', { name: 'feriados', rows: 3, value: config.feriados.join(' ') }))),
    h('h2', null, 'Categorías'),
    categoriasDe(estado.categorias).map((c) => plegable(c.nombre, formCategoria(ctx, c))),
    plegable('+ Categoría', formCategoria(ctx)),
    h('h2', null, 'Conexión'),
    h('p', { class: 'suave' }, leerConexion() ? '✓ Conexión guardada en este teléfono' : 'Sin conexión: los datos quedan solo en este teléfono.'),
    leerConexion() && accion('Sincronizar ahora', sincronizarAhora),
    plegable(leerConexion() ? 'Cambiar dirección y clave' : 'Conectar con tu hoja', formulario('Guardar y probar', async (datos) => {
      const conexion = validarConexion(datos.direccion, datos.clave);
      await llamar('ping', {}, conexion);
      guardarConexion(conexion);
      await sincronizarAhora();
      pintar();
    },
    campo('Dirección', entrada('direccion', { type: 'url', autocapitalize: 'off', spellcheck: 'false', required: true })),
    campo('Clave', entrada('clave', { type: 'password', autocapitalize: 'off', spellcheck: 'false', required: true })))),
  ];
}

function formCuenta({ estado, momento, guardar, pintar }, c) {
  const deuda = (cual, moneda) => {
    const corte = c?.deudaInicial?.map((d) => d.corte).sort();
    const delCorte = c?.deudaInicial?.filter((d) => d.moneda === moneda && d.corte === (cual === 'cerrado' ? corte[0] : corte.at(-1)));
    return comoTexto(delCorte?.[0]?.monto);
  };
  const credito = h('div', null,
    campo('Día de corte', entrada('diaCorte', { inputmode: 'numeric', value: c?.diaCorte ?? '28' })),
    campo('Día de pago', entrada('diaPago', { inputmode: 'numeric', value: c?.diaPago ?? '11' })),
    campo('Límite (opcional)', monto('limite', { value: comoTexto(c?.limite?.monto) })),
    campo('Moneda del límite', selector('limiteMoneda', MONEDAS, c?.limite?.moneda)),
    h('p', { class: 'suave' }, 'Lo que debes hoy, sin contar cuotas de tasa cero:'),
    campo('Corte que ya cerró, colones', monto('cerradoCRC', { value: deuda('cerrado', 'CRC') })),
    campo('Corte que ya cerró, dólares', monto('cerradoUSD', { value: deuda('cerrado', 'USD') })),
    campo('Corte abierto, colones', monto('abiertoCRC', { value: deuda('abierto', 'CRC') })),
    campo('Corte abierto, dólares', monto('abiertoUSD', { value: deuda('abierto', 'USD') })));
  const debito = h('div', null,
    campo('Moneda', selector('moneda', MONEDAS, c?.moneda)),
    campo('Saldo en el banco hoy', monto('saldo', { value: comoTexto(c?.saldoInicial) })));
  const clase = selector('clase', [['debito', 'Cuenta de débito'], ['credito', 'Tarjeta de crédito']], c?.clase, {
    disabled: Boolean(c),
    onchange: () => ver(),
  });
  const ver = () => { credito.hidden = clase.value !== 'credito'; debito.hidden = clase.value === 'credito'; };
  ver();
  const usada = c && estado.movimientos.some((m) => m.cuentaId === c.id || m.destinoId === c.id);

  return [formulario('Guardar', async (datos) => {
    await guardar({ cuentas: [cuentaDesde({ ...datos, clase: clase.value }, c, momento())] });
    pintar();
  },
  campo('Nombre', entrada('nombre', { value: c?.nombre ?? '', required: true })),
  campo('Clase', clase), debito, credito),
  c && !usada && accion('Eliminar cuenta', async () => {
    await guardar({ cuentas: [{ ...c, borrado: true }] });
    pintar();
  }, 'peligro')];
}

function formCategoria({ estado, guardar, pintar }, c) {
  return formulario('Guardar', async (datos) => {
    const nueva = categoriaDesde(c, datos.nombre, datos.tipos);
    const todas = categoriasDe(estado.categorias).map((otra) => (otra.id === nueva.id ? nueva : otra));
    if (!c) todas.push(nueva);
    await guardar({ categorias: estado.categorias.length ? [nueva] : todas });
    pintar();
  },
  campo('Nombre', entrada('nombre', { value: c?.nombre ?? '', required: true })),
  campo('Tipos, separados por coma', entrada('tipos', { value: c?.subtipos.map((s) => s.nombre).join(', ') ?? '' })));
}
