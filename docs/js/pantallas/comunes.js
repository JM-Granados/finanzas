import { quincenasPendientes } from '../cuadre.js';
import { quincenaConfirmada } from '../registro.js';
import { accion, dinero, fecha, h } from '../ui.js';

export const avisosDeQuincena = ({ estado, hoy, momento, guardar }) => quincenasPendientes(estado, hoy).map((dia) => h('div', { class: 'tarjeta' },
  h('p', null, `¿Ya entró la quincena del ${fecha(dia)} (${dinero(estado.config.quincena.monto, estado.config.quincena.moneda)})?`),
  accion('Sí, ya entró', () => guardar({ movimientos: [quincenaConfirmada(estado, dia, momento())] }), 'principal')));
