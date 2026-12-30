import { debitosPara, historialDe } from '../ahorros.js';
import { comisionDe, objetivoDesde, otroIgual, sacarAntes, terminarObjetivo } from '../objetivos.js';
import { saldoBanco } from '../motor.js';
import { leerMonto } from '../registro.js';
import { accion, cabeceraHoja, campo, comoTexto, dinero, elDia, enAmbas, enlace, entrada, formulario, grupo, h, MONEDAS, monto, plegable, renglon, selector, subtitulo, ver } from '../ui.js';

export const CADA_CUOTA = [['1', 'Cada mes'], ['quincena', 'Cada quincena']];
const CUESTA = {
  CRC: 'Sacar antes de que venza cuesta 1,5\u00a0% (mínimo ₡3.000). Si el banco te cobra otra comisión, corrígela aquí.',
  USD: 'Sacar antes de que venza cuesta 0,4\u00a0% (mínimo $6). Si el banco te cobra otra comisión, corrígela aquí.',
};

const enSuMoneda = (estado, moneda) => debitosPara(estado, moneda).filter((cuenta) => cuenta.moneda === moneda).map(({ id, nombre }) => [id, nombre]);

const faltaCuenta = (moneda) => [
  h('p', { class: 'nota' }, `Hace falta una cuenta de débito en ${moneda === 'CRC' ? 'colones' : 'dólares'} para pasarlo.`),
  enlace('Ir a Ajustes', '#ajustes'),
];

export function objetivo({ estado, hoy, momento, guardar, volver }, id) {
  const previo = estado.cuentas.find((cuenta) => cuenta.id === id);
  const igual = previo ? otroIgual(estado, previo) : {};
  const cabeza = cabeceraHoja(previo ? 'Crear otro igual' : 'Nuevo objetivo', volver, { icono: 'x', texto: 'Cancelar' });
  const cuentas = debitosPara(estado, igual.moneda);
  if (!cuentas.length) return [cabeza, h('p', { class: 'nota' }, 'Primero agrega la cuenta de donde sale la cuota.'), enlace('Ir a Ajustes', '#ajustes')];
  return [
    cabeza,
    h('p', { class: 'nota' }, 'Escribe lo mismo que pusiste en BAC Objetivos. La cuota la anoto sola en su fecha, y no cuenta como gasto.'),
    formulario('Crear objetivo', async (datos) => {
      await guardar(objetivoDesde(estado, datos, momento()));
      volver();
    },
    grupo(
      campo('Nombre', entrada('nombre', { value: igual.nombre ?? '', required: true, placeholder: 'Viaje' })),
      campo('Moneda', selector('moneda', MONEDAS, igual.moneda)),
      campo('Ahorrado hasta hoy', monto('saldo', { placeholder: '0' })),
      campo('Vence', entrada('vence', { type: 'date' }), { hoy })),
    subtitulo('Cuota'),
    grupo(
      campo('Monto', monto('monto', { value: comoTexto(igual.monto), required: true, placeholder: '0' })),
      campo('Se rebaja', selector('cadaMeses', CADA_CUOTA, igual.cadaMeses)),
      campo('Próximo rebajo', entrada('proximo', { type: 'date' }), { hoy }),
      campo('Sale de', selector('cuentaId', cuentas.map((cuenta) => [cuenta.id, cuenta.nombre]), igual.cuentaId))),
    h('p', { class: 'nota' }, 'El monto va en la moneda del objetivo. Si sale de una cuenta en otra moneda, lo paso con el dólar de Ajustes.')),
  ];
}

export function sacarDeObjetivo({ estado, hoy, momento, guardar, volver }, cuenta) {
  const { nombre, moneda } = cuenta;
  const cabeza = cabeceraHoja(`Sacar de ${nombre}`, volver, { icono: 'x', texto: 'Cancelar' });
  const cuentas = enSuMoneda(estado, moneda);
  if (!cuentas.length) return [cabeza, faltaCuenta(moneda)];
  const saldo = saldoBanco(cuenta, estado.movimientos, hoy);
  const comision = monto('comision', { placeholder: '0' });
  const calcular = ({ target }) => {
    try {
      const valor = leerMonto(target.value);
      comision.value = valor ? comoTexto(comisionDe(valor, moneda)) : '';
    } catch {
      comision.value = '';
    }
  };
  const saco = monto('monto', { required: true, placeholder: '0', oninput: calcular });
  return [
    cabeza,
    h('p', { class: 'nota' }, CUESTA[moneda]),
    formulario('Sacar', async (datos) => {
      const cambios = sacarAntes(estado, cuenta, { monto: leerMonto(datos.monto), comision: leerMonto(datos.comision || '0'), destinoId: datos.destinoId }, momento());
      if (cambios.cuentas && !confirm('Vas a sacar todo: pierdes el interés y el objetivo se cierra. ¿Seguir?')) return;
      await guardar(cambios);
      volver();
    }, grupo(
      renglon({ icono: 'piggy-bank', color: 'verde', titulo: 'Ahorrado', valor: dinero(saldo, moneda) }),
      campo('Saco', saco),
      campo('Comisión', comision),
      campo('Pasa a', selector('destinoId', cuentas)))),
    accion('Sacar todo', () => {
      saco.value = comoTexto(saldo);
      calcular({ target: saco });
    }),
  ];
}

export function alVencerlo({ estado, momento, guardar }, cuenta, saldo) {
  const cuentas = enSuMoneda(estado, cuenta.moneda);
  return [
    h('p', { class: 'nota' }, 'Ya venció: la plata pasó a tu cuenta principal de Objetivos y ahí no gana interés. Pásala a tu cuenta y anótalo aquí.'),
    cuentas.length ? formulario('Ya lo pasé', (datos) => guardar(terminarObjetivo(estado, cuenta, { real: leerMonto(datos.real), destinoId: datos.destinoId }, momento())), grupo(
      campo('Cuánto te quedó', monto('real', { value: comoTexto(saldo), required: true })),
      campo('Lo pasaste a', selector('destinoId', cuentas)))) : faltaCuenta(cuenta.moneda),
  ];
}

export function terminado({ estado, hoy, guardar }, cuenta) {
  const { id, nombre, moneda, vence, terminado: dia } = cuenta;
  const saldo = saldoBanco(cuenta, estado.movimientos, hoy);
  const { guardado, ganado } = historialDe(estado, cuenta, hoy);
  return plegable({ icono: 'check-circle', color: 'menta', titulo: nombre, detalle: `Terminó ${elDia(dia, hoy)}`, ...enAmbas(guardado + ganado, moneda) },
    grupo(
      renglon({ icono: 'piggy-bank', color: 'verde', titulo: 'Ahorraste', ...enAmbas(guardado, moneda) }),
      renglon({ icono: 'coins', color: 'amarillo', titulo: ganado < 0 ? 'Perdió' : 'Ganó', ...enAmbas(Math.abs(ganado), moneda) }),
      renglon({ icono: 'list-bullets', color: 'azul', titulo: 'Sus movimientos', href: `#movimientos/${id}` })),
    vence && enlace('Crear otro igual', `#objetivo/${id}`, 'principal'),
    saldo !== 0 && h('p', { class: 'nota' }, `Le quedó un saldo de ${ver(saldo, moneda)}. Ábrelo para pasarlo.`),
    (saldo !== 0 || !vence) && accion('Volver a abrirlo', () => {
      const { terminado: _, ...abierta } = cuenta;
      return guardar({ cuentas: [abierta] });
    }));
}
