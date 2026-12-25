import { cierreDe } from '../cierre.js';
import { categoriasDe } from '../registro.js';
import { cabeceraHoja, cifra, dinero, grupo, h, renglon, subtitulo } from '../ui.js';
import { conBarra, contraTope, iconoDeCategoria, rangoDe } from './comunes.js';

const comparado = (cambio) => (cambio ? `${dinero(Math.abs(cambio))} ${cambio > 0 ? 'más' : 'menos'} que la anterior` : 'Igual que la anterior');

function filaDePasada(estado, periodo, suya) {
  const categoria = categoriasDe(estado.categorias).find(({ id }) => id === suya.id);
  const [icono, color] = iconoDeCategoria(categoria);
  const { parte, color: colorDeBarra, detalle, clase } = contraTope(suya, true);
  return conBarra(renglon({ icono, color, titulo: categoria.nombre, detalle, clase, valor: dinero(suya.gastado), href: `#analisis/${periodo.id}/${suya.id}` }), parte, colorDeBarra);
}

export function cierre({ estado, hoy, volver }, pedido) {
  const { periodo, cerrado, entro, gasto, antes, conTope, pasadas, deuda } = cierreDe(estado, pedido, hoy);
  const sobra = entro - gasto;
  const baja = deuda.antes - deuda.despues;
  return [
    cabeceraHoja('Tu quincena', volver, { icono: 'caret-left', texto: 'Volver' }),
    h('div', { class: 'gastado' }, h('small', null, `${cerrado ? 'Gastaste' : 'Llevas gastado'} del ${rangoDe(periodo)}`), cifra(gasto), antes !== null && h('small', null, comparado(gasto - antes))),
    grupo(
      renglon({ icono: 'arrow-down-left', color: 'menta', titulo: 'Entró', valor: dinero(entro) }),
      renglon({ icono: 'wallet', color: sobra < 0 ? 'rojo' : 'verde', titulo: sobra < 0 ? 'Gastaste de más' : 'Quedó sin gastar', valor: dinero(Math.abs(sobra)), clase: sobra < 0 ? 'mal' : '' }),
      renglon({
        icono: 'credit-card', color: 'azul', titulo: baja > 0 ? 'Bajó lo que debes' : baja < 0 ? 'Subió lo que debes' : 'Debes lo mismo que antes',
        detalle: `Debes ${dinero(deuda.despues)}`, valor: baja !== 0 && dinero(Math.abs(baja)), clase: baja < 0 ? 'mal' : '',
      })),
    conTope && [
      subtitulo('Presupuesto'),
      grupo(pasadas.length ? pasadas.map((suya) => filaDePasada(estado, periodo, suya))
        : renglon({ icono: 'check-circle', color: 'menta', titulo: cerrado ? 'No te pasaste en nada' : 'Vas bien', detalle: 'Todo quedó dentro de tus topes' })),
    ],
    h('a', { class: 'boton secundario', href: `#analisis/${periodo.id}`, onclick: () => localStorage.setItem('periodo', 'quincena') }, 'Ver en qué se fue'),
  ];
}
