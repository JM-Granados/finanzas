import { activarAvisos } from '../avisos.js';
import { guardarConexion, leerConexion, llamar, validarConexion } from '../datos.js';
import { aCopia, cambiosDeCopia, deCopia, entregar, paraVaciar, resumenTexto } from '../exportar.js';
import { tasaDel } from '../dinero.js';
import { tasaDeFlex } from '../movimientos.js';
import { corregirPlan, cuentaDesde, cuentaEnUso, deudaInicialDe, dolarDesde, leerMonto, planDesde, porQueNoCierra, quincenaEscrita, reglasDe, reglasIniciales } from '../registro.js';
import { accion, cabeceraHoja, campo, comoTexto, dinero, elDia, entrada, fecha, formulario, grupo, h, MONEDAS, monto, plegable, renglon, selector, subtitulo } from '../ui.js';

const CLASES = { debito: 'Cuenta de débito', credito: 'Tarjeta de crédito', efectivo: 'Efectivo' };
const ASPECTO = { debito: { icono: 'bank', color: 'menta' }, credito: { icono: 'credit-card', color: 'azul' }, efectivo: { icono: 'wallet', color: 'verde' } };
const claseDe = ({ clase, efectivo }) => (efectivo ? 'efectivo' : clase);
const agregar = (titulo) => ({ icono: 'plus', color: 'menta', titulo, nuevo: true });

export function ajustes(ctx) {
  const { estado, hoy, guardar, sincronizarAhora, pintar, volver } = ctx;
  const enUso = estado.cuentas.filter(({ terminado }) => !terminado);
  const tarjetas = enUso.filter(({ clase }) => clase === 'credito');
  const { config } = estado;
  const guardarCopia = (clase) => accion('Guardar copia', () => entregar(`finanzas-copia-${hoy}.txt`, aCopia(ctx.estado.guardado, hoy)), clase);
  const cuantasReglas = reglasDe(estado).reduce((total, [, lista]) => total + lista.length, 0);

  return [
    cabeceraHoja('Ajustes', volver, { icono: 'caret-left', texto: 'Volver' }),
    subtitulo('Cuentas y tarjetas'),
    grupo(
      estado.cuentas.filter(({ clase }) => clase !== 'ahorro').map((c) => plegable({
        ...ASPECTO[claseDe(c)], titulo: c.nombre, detalle: c.terminado ? `Cerrada ${elDia(c.terminado, hoy)}` : CLASES[claseDe(c)],
      }, c.terminado ? yaCerrada(ctx, c) : formCuenta(ctx, c))),
      plegable(agregar('Agregar cuenta o tarjeta'), formCuenta(ctx)),
      renglon({ icono: 'piggy-bank', color: 'verde', titulo: 'Ahorros', detalle: 'No cuentan en lo que puedes gastar', href: '#ahorros' })),
    (tarjetas.length > 0 || estado.planes.length > 0) && subtitulo('Compras a tasa cero'),
    (tarjetas.length > 0 || estado.planes.length > 0) && grupo(
      estado.planes.map((p) => plegable({
        icono: 'coins', color: 'amarillo', titulo: p.comercio || 'Compra a cuotas', valor: dinero(p.total, p.moneda),
        detalle: `${p.plazo} cuotas, ${p.cuotasPagadas} pagadas antes de usar la app`,
      }, estado.movimientos.some(({ planId }) => planId === p.id)
        ? h('p', { class: 'nota' }, 'Tiene movimientos anotados: cámbiala desde Movimientos.')
        : [formulario('Guardar', async (datos) => {
          await guardar(corregirPlan(p, datos));
          pintar();
        }, grupo(
          campo('Total de la compra', monto('total', { value: comoTexto(p.total), required: true })),
          campo('Moneda', selector('moneda', MONEDAS, p.moneda))),
        h('p', { class: 'nota' }, 'Si la compra fue en dólares, escribe el total en dólares: cada cuota se pasa a colones con el dólar del BAC del día del corte.')),
        accion('Eliminar', async () => {
          await guardar({ planes: [{ ...p, borrado: true }] });
          pintar();
        }, 'peligro')])),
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
      const nuevo = { ...ctx.estado.config, id: 'config', feriados };
      const quincena = quincenaEscrita(datos, estado.cuentas.find(({ id }) => id === datos.cuentaId));
      if (quincena) nuevo.quincena = quincena;
      else delete nuevo.quincena;
      if (datos.tasa?.trim()) nuevo.tasaRef = leerMonto(datos.tasa) / 100;
      await guardar({ config: [nuevo] });
      return 'Guardado.';
    }, grupo(
    campo('Quincena', monto('quincena', { value: comoTexto(config.quincena?.monto), placeholder: '0' }), { icono: 'arrow-down-left', color: 'menta' }),
    campo('Entra a la cuenta', selector('cuentaId', enUso.filter((c) => claseDe(c) === 'debito').map((c) => [c.id, c.nombre]), config.quincena?.cuentaId), { icono: 'bank', color: 'azul' }),
    campo('Ideal al final', monto('ideal', { value: comoTexto(config.quincena?.ideal), placeholder: '10 %' }), { icono: 'shield-check', color: 'verde' }),
    campo('Mínimo al final', monto('minimo', { value: comoTexto(config.quincena?.minimo), placeholder: '0' }), { icono: 'scales', color: 'amarillo' }),
    tasaDeFlex(estado.movimientos)
      ? renglon({ icono: 'currency-dollar', color: 'verde', titulo: 'Dólar', detalle: 'De tu último cambio en Flex', valor: dinero(Math.round(config.tasaRef * 100)) })
      : campo('Dólar en colones', monto('tasa', { value: config.tasaRef && comoTexto(Math.round(config.tasaRef * 100)), placeholder: '0' }), { icono: 'currency-dollar', color: 'verde' }),
    campo('Feriados sin pago (mes-día)', h('textarea', { name: 'feriados', rows: 3, value: config.feriados.join(' ') }), { alto: true })),
    h('p', { class: 'nota' }, 'Lo ideal y lo mínimo son lo que quieres que te quede al final de cada quincena. Los usa "¿Me conviene?".')),
    grupo(dolarDelBAC(ctx)),
    subtitulo('Categorías y presupuesto'),
    grupo(
      renglon({ icono: 'tag', color: 'morado', titulo: 'Categorías', detalle: 'Lo que esperas que entre y salga, por quincena o mes', href: '#categorias' }),
      renglon({ icono: 'list-bullets', color: 'azul', titulo: 'Reglas', detalle: 'Dónde va cada comercio y cada palabra', valor: String(cuantasReglas), href: '#reglas' })),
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
        guardarCopia('principal')),
      plegable({ icono: 'arrow-down-left', color: 'azul', titulo: 'Cargar una copia', detalle: 'Recupera lo que falte aquí' }, cargarCopia(ctx)),
      plegable({ icono: 'x-circle', color: 'rojo', titulo: 'Empezar de cero', detalle: 'Borra cuentas, movimientos y todo lo demás' },
        h('p', { class: 'nota' }, 'Se borra aquí y en tu hoja. La conexión y los avisos se quedan. Guarda antes una copia, por si te arrepientes.'),
        guardarCopia(), vaciar(ctx))),
  ];
}

function dolarDelBAC({ estado, hoy, guardar, pintar }) {
  const ultimo = tasaDel(estado.dolar, hoy);
  const enColones = (precio) => dinero(Math.round(precio * 100));
  return plegable({
    icono: 'currency-dollar', color: 'azul', titulo: 'Dólar del BAC',
    detalle: ultimo ? `Compra ${enColones(ultimo.compra)} · venta ${enColones(ultimo.venta)} · ${elDia(ultimo.id, hoy)}` : 'Todavía no ha llegado',
  }, formulario('Guardar', async (datos) => {
    await guardar(dolarDesde(datos, hoy));
    pintar();
  }, grupo(
    campo('Compra', monto('compra', { value: ultimo && comoTexto(Math.round(ultimo.compra * 100)), required: true, placeholder: '0' })),
    campo('Venta', monto('venta', { value: ultimo && comoTexto(Math.round(ultimo.venta * 100)), required: true, placeholder: '0' }))),
  h('p', { class: 'nota' }, 'Llega solo cada mañana desde el Banco Central. La compra se usa en tus cuotas en dólares y en tu cupo; la venta, en lo que el BAC te cobra en colones. Escríbelo aquí solo si no ha llegado.')));
}

const CUANDO_AVISO = 'Al guardar una compra, cerca de un tope y de noche si hay algo por atender';

export const encenderAvisos = ({ estado, hoy, sincronizarAhora, pintar }, texto, clase) => accion(texto, async () => {
  try {
    await activarAvisos(estado, hoy);
  } finally {
    await sincronizarAhora();
    pintar();
  }
}, clase);

function vaciar(ctx) {
  const form = formulario('Borrar todo', async ({ palabra }) => {
    if (palabra.trim().toUpperCase() !== 'BORRAR') throw new Error('Escribe BORRAR para confirmar.');
    const error = await ctx.sincronizarAhora();
    if (error) throw new Error(`No se borró nada. ${error}`);
    await ctx.guardar(paraVaciar(ctx.estado.guardado));
    await ctx.sincronizarAhora();
    await ctx.guardar(paraVaciar(ctx.estado.guardado));
    location.hash = 'inicio';
  }, grupo(campo('Escribe BORRAR', entrada('palabra', { placeholder: 'BORRAR', autocapitalize: 'characters', spellcheck: 'false', required: true }))));
  form.querySelector('[type=submit]').className = 'peligro';
  return form;
}

function avisos(ctx) {
  const { estado } = ctx;
  const activar = (texto) => encenderAvisos(ctx, texto);
  const fila = (color, titulo, detalle) => grupo(renglon({ icono: 'bell', color, titulo, detalle }));
  if (!('PushManager' in window)) return [subtitulo('Avisos'), fila('gris', 'Avisos no disponibles', 'Abre la app desde tu pantalla de inicio')];
  if (Notification.permission === 'denied') return [subtitulo('Avisos'), fila('naranja', 'Avisos apagados en tu iPhone', 'Enciéndelos en Settings, Notifications, Finanzas')];
  if (estado.avisosApagados) return [subtitulo('Avisos'), fila('naranja', 'Se apagaron los avisos', 'No te están llegando a este teléfono'), activar('Encender avisos')];
  return estado.avisos && Notification.permission === 'granted'
    ? [subtitulo('Avisos'), fila('menta', 'Avisos activados', CUANDO_AVISO), activar('Enviar uno ahora')]
    : [subtitulo('Avisos'), fila('azul', 'Avisos en tu iPhone', CUANDO_AVISO), activar('Activar avisos')];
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

function yaCerrada({ guardar, pintar }, { terminado, ...cuenta }) {
  return [
    h('p', { class: 'nota' }, 'Ya no sale en Inicio ni al anotar. Sus movimientos siguen ahí y siguen contando.'),
    accion('Volver a abrirla', async () => {
      await guardar({ cuentas: [cuenta] });
      pintar();
    }),
  ];
}

function cerrar({ estado, hoy, guardar, pintar }, c) {
  const motivo = porQueNoCierra(estado, c, hoy);
  if (motivo) return h('p', { class: 'nota' }, `¿Ya no la usas? Para cerrarla falta algo. ${motivo}`);
  return [
    h('p', { class: 'nota' }, '¿Ya no la usas? Ciérrala: deja de salir en Inicio y sus movimientos se quedan.'),
    accion('Cerrar cuenta', async () => {
      await guardar({ cuentas: [{ ...c, terminado: hoy }] });
      pintar();
    }, 'peligro'),
  ];
}

function formCuenta(ctx, c) {
  const { estado, momento, guardar, pintar } = ctx;
  const usada = c && cuentaEnUso(estado, c.id);
  const deuda = (cual, moneda) => comoTexto(deudaInicialDe(c, cual, moneda));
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
  const digitos = h('div', { class: 'juntos' },
    campo('Últimos 4 dígitos', entrada('ultimos4', { inputmode: 'numeric', value: c?.ultimos4?.join(' ') ?? '', placeholder: '1234 5678' })),
    h('p', { class: 'nota renglon' }, 'De la cuenta IBAN y de cada tarjeta, para reconocer tus correos.'));
  const deEfectivo = h('p', { class: 'nota renglon' }, 'Cuando saques del cajero, anótalo como traspaso hacia aquí: no es un gasto.');
  const debito = h('div', { class: 'juntos' },
    !usada && campo('Moneda', selector('moneda', MONEDAS, c?.moneda)),
    campo(c ? 'Saldo inicial' : 'Saldo de hoy', monto('saldo', { value: comoTexto(c?.saldoInicial), placeholder: '0' })));
  const clase = selector('clase', Object.entries(CLASES), c && claseDe(c), {
    disabled: Boolean(c),
    onchange: () => ver(),
  });
  const ver = () => { credito.hidden = clase.value !== 'credito'; debito.hidden = clase.value === 'credito'; digitos.hidden = clase.value === 'efectivo'; deEfectivo.hidden = !digitos.hidden; };
  ver();

  return [formulario('Guardar', async (datos) => {
    await guardar({ cuentas: [cuentaDesde({ ...datos, clase: clase.value }, c, momento())], ...reglasIniciales(ctx.estado) });
    pintar();
  }, grupo(
  campo('Nombre', entrada('nombre', { value: c?.nombre ?? '', required: true, placeholder: 'BAC' })),
  campo('Clase', clase),
  digitos, debito, deEfectivo, credito)),
  c && (usada ? cerrar(ctx, c) : accion('Eliminar cuenta', async () => {
    await guardar({ cuentas: [{ ...c, borrado: true }] });
    pintar();
  }, 'peligro'))];
}
