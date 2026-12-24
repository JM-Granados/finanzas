import { activarAvisos } from '../avisos.js';
import { guardarConexion, leerConexion, llamar, validarConexion } from '../datos.js';
import { aCopia, cambiosDeCopia, deCopia, entregar, resumenTexto } from '../exportar.js';
import { tasaDeFlex } from '../movimientos.js';
import { categoriaDesde, categoriasDe, cuentaDesde, leerMonto, planDesde } from '../registro.js';
import { accion, cabeceraHoja, campo, comoTexto, dinero, entrada, fecha, formulario, grupo, h, monto, plegable, renglon, selector, subtitulo } from '../ui.js';
import { iconoDeCategoria } from './comunes.js';

const MONEDAS = [['CRC', 'Colones'], ['USD', 'Dólares']];
const agregar = (titulo) => ({ icono: 'plus', color: 'menta', titulo, nuevo: true });

export function ajustes(ctx) {
  const { estado, hoy, guardar, sincronizarAhora, pintar, volver } = ctx;
  const tarjetas = estado.cuentas.filter(({ clase }) => clase === 'credito');
  const { config } = estado;

  return [
    cabeceraHoja('Ajustes', volver, { icono: 'caret-left', texto: 'Volver' }),
    subtitulo('Cuentas y tarjetas'),
    grupo(
      estado.cuentas.map((c) => plegable({
        icono: c.clase === 'credito' ? 'credit-card' : 'bank', color: c.clase === 'credito' ? 'azul' : 'menta',
        titulo: c.nombre, detalle: c.clase === 'credito' ? 'Tarjeta de crédito' : 'Cuenta de débito',
      }, formCuenta(ctx, c))),
      plegable(agregar('Agregar cuenta o tarjeta'), formCuenta(ctx))),
    (tarjetas.length > 0 || estado.planes.length > 0) && subtitulo('Compras a tasa cero'),
    (tarjetas.length > 0 || estado.planes.length > 0) && grupo(
      estado.planes.map((p) => plegable({
        icono: 'coins', color: 'amarillo', titulo: p.comercio || 'Compra a cuotas', valor: dinero(p.total, p.moneda),
        detalle: `${p.plazo} cuotas, ${p.cuotasPagadas} pagadas antes de usar la app`,
      }, estado.movimientos.some(({ planId }) => planId === p.id)
        ? h('p', { class: 'nota' }, 'Tiene movimientos anotados: cámbiala desde Movimientos.')
        : accion('Eliminar', async () => {
          await guardar({ planes: [{ ...p, borrado: true }] });
          pintar();
        }, 'peligro'))),
    tarjetas.length > 0 && plegable(agregar('Agregar compra a cuotas'), formulario('Agregar', async (datos) => {
      await guardar({ planes: [planDesde(datos, tarjetas.find(({ id }) => id === datos.cuentaId), hoy)] });
      pintar();
    }, grupo(
    campo('Tarjeta', selector('cuentaId', tarjetas.map((t) => [t.id, t.nombre]))),
    campo('Comercio', entrada('comercio', { placeholder: 'Opcional' })),
    campo('Total de la compra', monto('total', { required: true, placeholder: '0' })),
    campo('Moneda', selector('moneda', MONEDAS)),
    campo('Número de cuotas', entrada('plazo', { inputmode: 'numeric', required: true, placeholder: '0' })),
    campo('Cuotas que ya pagaste', entrada('pagadas', { inputmode: 'numeric', value: '0' })),
    campo('Próxima cuota', selector('proximo', [['abierto', 'Corte abierto'], ['cerrado', 'Corte ya cerrado']])))))),
    subtitulo('Quincena y dólar'),
    formulario('Guardar', async (datos) => {
      const feriados = datos.feriados.split(/[\s,]+/).filter(Boolean);
      if (feriados.some((d) => !/^(\d{4}-)?\d{2}-\d{2}$/.test(d))) throw new Error('Los feriados van como 12-25 o 2027-03-25.');
      const nuevo = { ...config, id: 'config', feriados };
      if (datos.quincena.trim()) {
        const cuenta = estado.cuentas.find(({ id }) => id === datos.cuentaId);
        if (!cuenta) throw new Error('Primero agrega una cuenta de débito.');
        nuevo.quincena = { monto: leerMonto(datos.quincena), moneda: cuenta.moneda, cuentaId: cuenta.id };
      }
      if (datos.tasa?.trim()) nuevo.tasaRef = leerMonto(datos.tasa) / 100;
      await guardar({ config: [nuevo] });
      return 'Guardado.';
    }, grupo(
    campo('Quincena', monto('quincena', { value: comoTexto(config.quincena?.monto), placeholder: '0' }), { icono: 'arrow-down-left', color: 'menta' }),
    campo('Entra a la cuenta', selector('cuentaId', estado.cuentas.filter(({ clase }) => clase === 'debito').map((c) => [c.id, c.nombre]), config.quincena?.cuentaId), { icono: 'bank', color: 'azul' }),
    tasaDeFlex(estado.movimientos)
      ? renglon({ icono: 'currency-dollar', color: 'verde', titulo: 'Dólar', detalle: 'De tu último cambio en Flex', valor: dinero(Math.round(config.tasaRef * 100)) })
      : campo('Dólar en colones', monto('tasa', { value: config.tasaRef && comoTexto(Math.round(config.tasaRef * 100)), placeholder: '0' }), { icono: 'currency-dollar', color: 'verde' }),
    campo('Feriados sin pago (mes-día)', h('textarea', { name: 'feriados', rows: 3, value: config.feriados.join(' ') }), { alto: true }))),
    subtitulo('Categorías'),
    grupo(
      categoriasDe(estado.categorias).map((c) => {
        const [icono, color] = iconoDeCategoria(c.id);
        return plegable({ icono, color, titulo: c.nombre, detalle: c.subtipos.map((s) => s.nombre).join(', ') }, formCategoria(ctx, c));
      }),
      plegable(agregar('Agregar categoría'), formCategoria(ctx))),
    subtitulo('Conexión'),
    grupo(renglon(leerConexion()
      ? { icono: 'cloud', color: 'menta', titulo: 'Conectada con tu hoja', detalle: 'La clave está guardada en este teléfono' }
      : { icono: 'cloud', color: 'gris', titulo: 'Sin conexión', detalle: 'Los datos quedan solo en este teléfono' }),
    plegable({ icono: 'link', color: 'azul', titulo: leerConexion() ? 'Cambiar dirección y clave' : 'Conectar con tu hoja' }, formulario('Guardar y probar', async (datos) => {
      const conexion = validarConexion(datos.direccion, datos.clave);
      await llamar('ping', {}, conexion);
      guardarConexion(conexion);
      await sincronizarAhora();
      pintar();
    }, grupo(
    campo('Dirección', entrada('direccion', { type: 'url', autocapitalize: 'off', spellcheck: 'false', required: true })),
    campo('Clave', entrada('clave', { type: 'password', autocapitalize: 'off', spellcheck: 'false', required: true })))))),
    leerConexion() && accion('Sincronizar ahora', sincronizarAhora),
    leerConexion() && avisos(ctx),
    subtitulo('Tus datos'),
    grupo(
      plegable({ icono: 'list-bullets', color: 'morado', titulo: 'Compartir con mi IA', detalle: 'Tu resumen y tus movimientos' },
        h('p', { class: 'nota' }, 'No lleva números de cuenta, tarjeta, teléfono ni referencia. Sí lleva montos, comercios, descripciones y nombres de personas.'),
        accion('Compartir', () => entregar(`finanzas-para-ia-${hoy}.txt`, resumenTexto(ctx.estado, hoy)), 'principal')),
      plegable({ icono: 'shield-check', color: 'menta', titulo: 'Guardar copia', detalle: 'Para tenerla en iCloud Drive' },
        h('p', { class: 'nota' }, 'Elige Guardar en Archivos y luego iCloud Drive. Lleva todos tus datos, así que no la compartas con nadie.'),
        accion('Guardar copia', () => entregar(`finanzas-copia-${hoy}.txt`, aCopia(ctx.estado.guardado, hoy)), 'principal')),
      plegable({ icono: 'arrow-down-left', color: 'azul', titulo: 'Cargar una copia', detalle: 'Recupera lo que falte aquí' }, cargarCopia(ctx))),
  ];
}

function avisos({ estado, hoy, sincronizarAhora, pintar }) {
  const activar = (texto) => accion(texto, async () => {
    try {
      await activarAvisos(estado, hoy);
    } finally {
      await sincronizarAhora();
      pintar();
    }
  });
  const fila = (color, titulo, detalle) => grupo(renglon({ icono: 'bell', color, titulo, detalle }));
  if (!('PushManager' in window)) return [subtitulo('Avisos'), fila('gris', 'Avisos no disponibles', 'Abre la app desde tu pantalla de inicio')];
  if (Notification.permission === 'denied') return [subtitulo('Avisos'), fila('naranja', 'Avisos apagados en tu iPhone', 'Enciéndelos en Settings, Notifications, Finanzas')];
  return estado.avisos && Notification.permission === 'granted'
    ? [subtitulo('Avisos'), fila('menta', 'Avisos activados', 'De noche, solo si hace falta'), activar('Enviar uno ahora')]
    : [subtitulo('Avisos'), fila('azul', 'Un aviso de noche', 'Solo si hay algo que atender'), activar('Activar avisos')];
}

function cargarCopia(ctx) {
  const resultado = h('div', { role: 'status' });
  const mostrar = async ({ target }) => {
    const [archivo] = target.files;
    if (!archivo) return;
    try {
      const copia = deCopia(await archivo.text());
      const { cambios, faltan, distintos } = cambiosDeCopia(ctx.estado.guardado, copia);
      const trae = `Copia del ${fecha(copia.fecha)} de ${copia.fecha.slice(0, 4)}. Movimientos: ${copia.tablas.movimientos.length}.`;
      resultado.replaceChildren(...(faltan || distintos ? [
        h('p', { class: 'nota' }, `${trae} Datos que no tienes aquí: ${faltan}. Datos distintos, que volverán a como estaban en la copia: ${distintos}. Lo demás no se toca.`),
        accion('Cargar esta copia', async () => {
          await ctx.guardar(cambios);
          location.hash = 'inicio';
        }, 'principal'),
      ] : [h('p', { class: 'nota' }, `${trae} Ya tienes todo lo que hay en ella.`)]));
    } catch (error) {
      resultado.replaceChildren(h('p', { class: 'aviso' }, error.message));
    } finally {
      target.value = '';
    }
  };
  const archivo = h('input', { type: 'file', hidden: true, 'aria-label': 'Archivo de la copia', onchange: mostrar });
  return [archivo, accion('Elegir archivo', () => archivo.click()), resultado];
}

function formCuenta({ estado, momento, guardar, pintar }, c) {
  const deuda = (cual, moneda) => {
    const corte = c?.deudaInicial?.map((d) => d.corte).sort();
    const delCorte = c?.deudaInicial?.filter((d) => d.moneda === moneda && d.corte === (cual === 'cerrado' ? corte[0] : corte.at(-1)));
    return comoTexto(delCorte?.[0]?.monto);
  };
  const credito = h('div', { class: 'juntos' },
    campo('Día de corte', entrada('diaCorte', { inputmode: 'numeric', value: c?.diaCorte ?? '28' })),
    campo('Día de pago', entrada('diaPago', { inputmode: 'numeric', value: c?.diaPago ?? '11' })),
    campo('Límite', monto('limite', { value: comoTexto(c?.limite?.monto), placeholder: 'Opcional' })),
    campo('Moneda del límite', selector('limiteMoneda', MONEDAS, c?.limite?.moneda)),
    h('p', { class: 'nota renglon' }, 'Lo que debes hoy, sin contar cuotas de tasa cero:'),
    campo('Corte ya cerrado, ₡', monto('cerradoCRC', { value: deuda('cerrado', 'CRC'), placeholder: '0' })),
    campo('Corte ya cerrado, $', monto('cerradoUSD', { value: deuda('cerrado', 'USD'), placeholder: '0' })),
    campo('Corte abierto, ₡', monto('abiertoCRC', { value: deuda('abierto', 'CRC'), placeholder: '0' })),
    campo('Corte abierto, $', monto('abiertoUSD', { value: deuda('abierto', 'USD'), placeholder: '0' })));
  const debito = h('div', { class: 'juntos' },
    campo('Moneda', selector('moneda', MONEDAS, c?.moneda)),
    campo(c ? 'Saldo inicial' : 'Saldo en el banco hoy', monto('saldo', { value: comoTexto(c?.saldoInicial), placeholder: '0' })));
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
  }, grupo(
  campo('Nombre', entrada('nombre', { value: c?.nombre ?? '', required: true, placeholder: 'BAC' })),
  campo('Clase', clase),
  campo('Últimos 4 dígitos', entrada('ultimos4', { inputmode: 'numeric', value: c?.ultimos4?.join(' ') ?? '', placeholder: '1234 5678' })),
  h('p', { class: 'nota renglon' }, 'De la cuenta IBAN y de cada tarjeta, para reconocer tus correos.'),
  debito, credito)),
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
  }, grupo(
  campo('Nombre', entrada('nombre', { value: c?.nombre ?? '', required: true, placeholder: 'Mascotas' })),
  campo('Tipos, separados por coma', h('textarea', { name: 'tipos', rows: 2, value: c?.subtipos.map((s) => s.nombre).join(', ') ?? '' }), { alto: true })));
}
