import { leerConexion } from '../datos.js';
import { deudasPara, verDeuda } from '../deudas.js';
import { entra } from '../movimientos.js';
import {
  asignarDigitos, clasificar, correoAtrasado, correosRaros, descartarDigitos, digitosSinCuenta, esSinpe, gastosParaDevolver, nombreDeRegla, pendientes, personaDe, responderDePaso, responderDoble, responderPrestamo, responderRepetido,
  sePuedeDividir, sePuedeRecordar, sinRecibo, sugerirDivision,
} from '../revision.js';
import {
  accion, cabecera, campo, diaCercano, enlace, entrada, fichas, formulario, grupo, h, insignia, interruptor, momentoLocal, plegable, renglon, segmentos, subtitulo, ver,
} from '../ui.js';
import { eleccionDeCategoria, eleccionDeCuenta, eleccionDeFuente, eleccionDeGasto, loQueMueve, preguntaDeTraspaso, rotulo } from './comunes.js';

export const SALE = [['gasto', 'Gasto'], ['de_paso_salida', 'De paso'], ['presto', 'Presté'], ['abono_mio', 'Aboné'], ['ahorro', 'Traspaso']];
const ENTRA = [['ingreso', 'Ingreso'], ['me_devuelven', 'Me devuelven'], ['de_paso_entrada', 'De paso'], ['me_prestan', 'Préstamo'], ['abono_recibido', 'Me abonan'], ['ahorro', 'Traspaso']];
const PLAZOS = [['', 'No'], ['3', '3'], ['6', '6'], ['12', '12'], ['24', '24']];
const DE_QUIEN = { presto: '¿A quién le prestaste?', me_prestan: '¿Quién te prestó?', abono_mio: '¿Cuál préstamo pagaste?', abono_recibido: '¿Quién te abonó?' };

export function revisar(ctx, id) {
  const { estado, hoy, guardar, actualizarCorreo } = ctx;
  const lista = pendientes(estado);
  const raros = correosRaros(estado);
  const elegido = lista.find(({ m }) => m.id === id);
  const desconocida = !elegido && digitosSinCuenta(estado)[0];
  const actual = elegido ?? (desconocida ? undefined : lista[0]);
  const siguientes = lista.filter((otro) => otro !== actual);

  const responder = async (cambios) => {
    await guardar(cambios);
    scrollTo(0, 0);
  };
  const hora = (texto) => `${diaCercano(texto.slice(0, 10), hoy)}, ${texto.slice(11, 16)}`;
  const fila = (m, href) => renglon({
    ...rotulo(estado, { ...m, estado: 'ok' }), detalle: hora(m.fecha), href, ...loQueMueve(m),
  });

  return [
    cabecera('Por revisar'),
    correoAtrasado(estado) && h('p', { class: 'aviso' }, `Los correos no se leen desde el ${momentoLocal(estado.correo)}`),
    desconocida && preguntarCuenta(ctx, desconocida, responder),
    actual && preguntar(ctx, actual, { fila, responder }),
    siguientes.length > 0 && [
      subtitulo('Siguientes', h('span', null, String(siguientes.length))),
      grupo(siguientes.slice(0, 30).map(({ m }) => fila(m, `#revisar/${m.id}`))),
    ],
    raros.length > 0 && [
      subtitulo('Correos que no entendí'),
      grupo(raros.map((correo) => plegable({ icono: 'x-circle', color: 'naranja', titulo: correo.asunto || 'Sin asunto', detalle: hora(correo.fecha) },
        h('p', { class: 'nota' }, 'Búscalo en tu Gmail. Si movió plata, anótalo a mano.'),
        enlace('Anotarlo', '#nuevo'),
        accion('Ya lo vi', () => guardar({ correos: [{ ...correo, resultado: 'visto' }] }))))),
    ],
    !actual && !desconocida && !raros.length && h('div', { class: 'vacio' }, insignia('check-circle', 'menta'), h('p', null, 'No hay nada por revisar.')),
    leerConexion() && accion('Leer correos ahora', actualizarCorreo),
  ];
}

function preguntarCuenta({ estado }, { digitos, movimientos }, responder) {
  const nombres = [...new Set(movimientos.map((m) => rotulo(estado, { ...m, estado: 'ok' }).titulo))].slice(0, 3).join(', ');
  const opciones = estado.cuentas.filter(({ efectivo, terminado }) => !efectivo && !terminado).map((c) => [c.nombre, asignarDigitos(estado, digitos, c.id)]).filter(([, cambios]) => cambios.movimientos.length);
  return [
    subtitulo(`¿De qué cuenta es la terminación ${digitos}?`),
    grupo(
      renglon({
        icono: 'credit-card', color: 'naranja', titulo: nombres,
        detalle: movimientos.length === 1 ? '1 movimiento sin cuenta' : `${movimientos.length} movimientos sin cuenta`,
      }),
      opciones.map(([nombre, cambios]) => accion(nombre, () => responder(cambios))),
      enlace('Otra: agregarla en Ajustes', '#ajustes'),
      accion('No es mía', () => responder(descartarDigitos(estado, digitos)), 'peligro')),
  ];
}

function preguntar(ctx, { m, pregunta, otro, cuotas, posibles }, { fila, responder }) {
  const { estado, hoy } = ctx;
  const masOpciones = enlace('Más opciones', `#editar/${m.id}`);
  const entro = sugerirDivision(estado, m);
  const aviso = entro && h('p', { class: 'nota' }, `Antes entraron ${ver(entro.monto, entro.moneda)} (${diaCercano(entro.fecha.slice(0, 10), hoy)}, ${entro.fecha.slice(11, 16)}) y no han salido.`);
  const partir = sePuedeDividir(estado, m)
    && enlace(entro ? `Solo ${ver(m.monto - entro.monto, m.moneda)} son míos` : pregunta === 'de_paso' ? 'Solo una parte' : 'Dividir en partes', `#dividir/${m.id}`);
  if (pregunta === 'repetido') {
    return [
      subtitulo('¿Es el mismo que anotaste?'),
      grupo(fila(m), fila(otro)),
      accion('Sí, es el mismo', () => responder(responderRepetido(m, true)), 'principal'),
      accion('No, son dos', () => responder(responderRepetido(m, false))),
    ];
  }
  if (pregunta === 'doble') {
    return [
      subtitulo('¿Te cobraron dos veces?'),
      grupo(fila(m), fila(otro)),
      h('p', { class: 'nota' }, 'Es el mismo monto en el mismo lugar, con menos de dos horas entre los dos.'),
      accion('Son dos compras', () => responder(responderRepetido(m, false)), 'principal'),
      accion('Me cobraron doble', () => responder(responderDoble(m))),
      h('p', { class: 'nota' }, 'Si fue doble, queda marcado para que lo reclames. Sigue contando hasta que el banco te lo devuelva.'),
    ];
  }
  if (pregunta === 'traspaso') {
    const pasar = ({ id }) => () => responder(clasificar(estado, m, { tipo: 'ahorro', ahorroId: id }, hoy));
    return [
      subtitulo(preguntaDeTraspaso(posibles)),
      grupo(fila(m)),
      posibles.length === 1 ? accion(`Sí, a ${posibles[0].nombre}`, pasar(posibles[0]), 'principal') : posibles.map((cuenta) => accion(cuenta.nombre, pasar(cuenta))),
      accion('No, fue otra cosa', () => responder(responderRepetido(m, false))),
      h('p', { class: 'nota' }, `Pasar plata entre tus cuentas no es un gasto.${posibles.length === 1 ? ' Si dices que sí, los próximos los anoto solo y te aviso.' : ''}`),
    ];
  }
  if (pregunta === 'completar') {
    return [
      subtitulo('Falta un dato'),
      grupo(fila(m)),
      h('p', { class: 'nota' }, 'El correo no dice de qué cuenta salió o cuánto fue en la otra moneda.'),
      h('a', { class: 'boton', href: `#editar/${m.id}` }, 'Completar'),
    ];
  }
  if (pregunta === 'de_paso') {
    return [
      subtitulo('¿Fue plata de paso?'),
      grupo(fila(m), otro && fila(otro)),
      h('p', { class: 'nota' }, 'De paso: entra y sale por tu cuenta, pero no es ingreso ni gasto tuyo.'),
      aviso,
      accion('Sí, de paso', () => responder(responderDePaso(m, otro, true)), 'principal'),
      partir,
      accion('No', () => responder(responderDePaso(m, otro, false))),
    ];
  }
  if (pregunta === 'prestamo') return [subtitulo(DE_QUIEN[m.tipo]), grupo(fila(m)), preguntarPersona(ctx, m, responder), masOpciones];

  const categoria = eleccionDeCategoria(estado, m);
  const gasto = entra(m) && eleccionDeGasto(estado, m, esSinpe(m) ? 'Elige' : 'No está aquí', gastoParecido(estado, m));
  const ahorro = eleccionDeCuenta(estado, m);
  const fuente = eleccionDeFuente(estado, hoy, m);
  const tipoDe = ({ tipo = m.tipo, devuelveId }) => (!esSinpe(m) && devuelveId ? 'me_devuelven' : tipo);
  const form = formulario('Guardar', (datos) => responder(clasificar(estado, m, {
    ...datos, tipo: tipoDe(datos), cuotas: Number(datos.cuotas || 0), siempre: datos.siempre === 'on',
  }, hoy)),
  esSinpe(m) && fichas('tipo', entra(m) ? ENTRA : SALE, m.tipo),
  gasto && gasto.nodo,
  ahorro,
  categoria.nodo,
  fuente.nodo,
  cuotas && [h('p', { class: 'nota' }, '¿La pasaste a tasa cero? ¿A cuántas cuotas?'), segmentos('cuotas', PLAZOS, '')],
  sePuedeRecordar(m) && grupo(interruptor(`Siempre igual para ${m.comercio ? nombreDeRegla(m) : `“${m.concepto}”`}`, 'siempre', Boolean(m.comercio))));
  const ajustar = () => {
    const tipo = tipoDe(Object.fromEntries(new FormData(form)));
    if (gasto) gasto.nodo.hidden = esSinpe(m) ? tipo !== 'me_devuelven' : !gasto.gastos.length;
    ahorro.hidden = tipo !== 'ahorro';
    categoria.ajustar({ ...m, tipo });
    fuente.ajustar(tipo === 'gasto');
  };
  form.addEventListener('change', ({ target }) => {
    if (['categoriaId', 'subtipoId'].includes(target.name)) fuente.proponer(Object.fromEntries(new FormData(form)));
    ajustar();
  });
  ajustar();
  form.classList.add('pregunta');
  const deUber = sinRecibo(m);
  return [
    subtitulo('¿Qué fue?'), grupo(fila(m)),
    deUber && h('p', { class: 'nota' }, 'No llegó el recibo de Uber. El banco avisa un monto estimado que a veces cambia o se anula. Revisa en Uber si te lo cobraron.'),
    aviso, entro && partir, form,
    deUber && accion('No se cobró', () => responder(responderRepetido(m, true))),
    !entro && partir, masOpciones,
  ];
}

function gastoParecido(estado, m) {
  if (m.devuelveId || !m.comercio) return m.devuelveId;
  const [primero] = gastosParaDevolver(estado, m);
  return primero?.m.comercio === m.comercio ? primero.m.id : undefined;
}

function preguntarPersona({ estado, hoy }, m, responder) {
  const abiertas = deudasPara(estado, m).filter((deuda) => verDeuda(deuda, estado.movimientos, hoy).saldo > 0);
  const conocidas = abiertas.map((deuda) => accion(deuda.persona, () => responder(responderPrestamo(estado, m, { deudaId: deuda.id }))));
  if (['presto', 'me_prestan'].includes(m.tipo)) {
    const form = formulario('Guardar', (datos) => responder(responderPrestamo(estado, m, datos)), grupo(
      campo(conocidas.length ? 'Otra persona' : 'Nombre', entrada('persona', { value: personaDe(m), required: true, placeholder: '¿Quién?' }))));
    form.classList.add('pregunta');
    return [conocidas, form];
  }
  return conocidas.length ? conocidas : [
    h('p', { class: 'nota' }, 'No tienes ese préstamo anotado. Agrégalo en Deudas con lo que se debe hoy.'),
    enlace('Ir a Deudas', '#deudas'),
  ];
}
