import { aCRC } from '../dinero.js';
import { icono } from '../iconos.js';
import { puedoPagar, resumen } from '../motor.js';
import { leerMonto } from '../registro.js';
import { correoAtrasado, faltanPorRevisar } from '../revision.js';
import { cabecera, campo, cifra, dinero, fecha, formulario, grupo, h, insignia, momentoLocal, monto, renglon, selector, subtitulo } from '../ui.js';
import { avisosDeQuincena, filaDeMovimiento } from './comunes.js';

const SVG = 'http://www.w3.org/2000/svg';

function arco(parte) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 300 158');
  svg.setAttribute('class', 'arco');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<defs><linearGradient id="tono"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#60a5fa"/></linearGradient></defs>
    <path d="M20 148a130 130 0 0 1 260 0"/>${parte > 0 ? `<path d="M20 148a130 130 0 0 1 260 0" pathLength="100" stroke="url(#tono)" stroke-dasharray="${parte * 100} 200"/>` : ''}`;
  return svg;
}

const ficha = (nombre, color, texto, valor, clase = '') => h('div', { class: 'tarjeta' },
  insignia(nombre, color), h('small', null, texto), h('strong', { class: clase }, valor));

export function inicio(ctx) {
  const { estado, hoy } = ctx;
  if (!estado.cuentas.some(({ clase }) => clase === 'debito')) {
    return [cabecera('Inicio'), h('div', { class: 'vacio' }, insignia('wallet', 'menta'),
      h('p', null, 'Para empezar, agrega tu cuenta, tu tarjeta y tu quincena.'),
      h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes'))];
  }
  const r = resumen(estado, hoy);
  const porRevisar = faltanPorRevisar(estado);
  const atrasado = correoAtrasado(estado);
  const cuadrados = estado.cuentas.filter(({ clase }) => clase === 'debito').map(({ cuadrado }) => cuadrado);
  const cuadrado = cuadrados.every(Boolean) && cuadrados.sort()[0];
  const ultimos = estado.movimientos.filter((m) => m.estado !== 'ignorado').sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3);
  const resultado = h('div', { role: 'status' });

  return [
    cabecera('Inicio'),
    h('div', { class: 'medidor' },
      arco(r.banco > 0 ? Math.min(1, Math.max(0, r.disponible / r.banco)) : 0),
      h('div', null,
        h('small', null, 'Disponible'),
        cifra(r.disponible),
        h('small', null, `de ${dinero(r.banco)} en el banco`),
        h('a', { class: `sello ${cuadrado ? 'entra' : ''}`, href: '#cuadre' },
          cuadrado && icono('check-circle'), cuadrado ? `Cuadrado hasta el ${fecha(cuadrado)}` : 'Sin cuadrar con el banco'))),
    h('div', { class: 'fichero' },
      ficha('credit-card', 'azul', 'Comprometido', dinero(r.comprometido)),
      r.apartado > 0 && ficha('wallet', 'amarillo', 'Apartado', dinero(r.apartado)),
      r.margen < 0
        ? ficha('x-circle', 'rojo', 'Te faltan', dinero(-r.margen), 'mal')
        : ficha('shield-check', 'menta', 'Sin riesgo', dinero(r.margen))),
    h('p', { class: 'nota' }, r.margen < 0
      ? 'Es lo que falta para pagar a tiempo, contando las quincenas que vienen.'
      : 'Sin riesgo: lo que puedes gastar contando las quincenas que faltan y lo que vence antes.'),
    avisosDeQuincena(ctx),
    (porRevisar > 0 || estado.correo) && grupo(renglon({
      ...(porRevisar || atrasado ? { icono: 'tag', color: 'naranja' } : { icono: 'check-circle', color: 'menta' }),
      titulo: porRevisar ? `${porRevisar} por revisar` : 'Nada por revisar', href: '#revisar',
      detalle: estado.correo && `${atrasado ? 'Los correos no se leen desde el' : 'Correos leídos:'} ${momentoLocal(estado.correo)}`,
    })),
    ultimos.length > 0 && [
      subtitulo('Últimos movimientos', h('a', { href: '#movimientos' }, 'Ver todos')),
      grupo(ultimos.map((m) => filaDeMovimiento(estado, m))),
    ],
    r.quincenas.length > 0 && [
      subtitulo('Próximas quincenas'),
      grupo(r.quincenas.map((q) => renglon({
        icono: 'calendar-blank', color: 'menta', titulo: fecha(q.fecha), valor: dinero(q.queda), clase: q.queda < 0 ? 'mal' : '',
        detalle: `Entra ${dinero(q.entra)} · sale ${dinero(q.comprometido)}`,
      }))),
    ],
    subtitulo('¿Puedo pagar esto?'),
    formulario('Calcular', (datos) => {
      const cuenta = estado.cuentas.find(({ id }) => id === datos.cuentaId);
      const gasto = { monto: leerMonto(datos.monto), moneda: datos.moneda, cuentaId: cuenta.id };
      aCRC(gasto.monto, gasto.moneda, estado.config.tasaRef);
      const { alcanza, margenDespues } = puedoPagar(estado, hoy, gasto);
      resultado.replaceChildren(grupo(renglon({
        icono: alcanza ? 'check-circle' : 'x-circle', color: alcanza ? 'menta' : 'rojo', titulo: alcanza ? 'Sí alcanza' : 'No alcanza',
        detalle: alcanza ? 'Te quedaría' : 'Te faltarían', valor: dinero(Math.abs(margenDespues)), clase: alcanza ? '' : 'mal',
      })));
    }, grupo(
      campo('Monto', monto('monto', { required: true, placeholder: '0' })),
      campo('Moneda', selector('moneda', [['CRC', 'Colones'], ['USD', 'Dólares']])),
      campo('Con', selector('cuentaId', estado.cuentas.map((c) => [c.id, c.nombre]))))),
    resultado,
  ];
}
