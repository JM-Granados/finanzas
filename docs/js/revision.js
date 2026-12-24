import { esPrestamo } from './deudas.js';
import { entra } from './movimientos.js';
import { movimientoDesde, prestamoDesde } from './registro.js';

const DIA = 24 * 60 * 60 * 1000;
const DOS_HORAS = 2 * 60 * 60 * 1000;
const UMBRAL_TASA_CERO = 5000000;
const ACCIONES = {
  gasto: 'gasto', de_paso_salida: 'de_paso', de_paso_entrada: 'de_paso',
  presto: 'prestamo', me_prestan: 'prestamo', abono_mio: 'pago_prestamo', abono_recibido: 'pago_prestamo',
};

export const esSinpe = ({ id }) => Boolean(id?.startsWith('sinpe-'));

const instante = ({ fecha }) => Date.parse(`${fecha}:00Z`);
const dia = ({ fecha }) => Date.parse(fecha.slice(0, 10));
const mismoMonto = (a, b) => a.monto === b.monto && a.moneda === b.moneda;
const esDePaso = ({ tipo }) => tipo.startsWith('de_paso');
const cuentaDe = ({ cuentas }, id) => cuentas.find((cuenta) => cuenta.id === id);

export function correoAtrasado({ correo, sincronizado }) {
  return Boolean(correo) && Date.parse(sincronizado) - Date.parse(correo) > DOS_HORAS;
}

export function digitosSinCuenta({ cuentas, movimientos }) {
  const conocidos = new Set(cuentas.flatMap(({ ultimos4 = [] }) => ultimos4));
  const porDigitos = new Map();
  for (const m of movimientos) {
    if (m.estado !== 'por_revisar') continue;
    const faltan = [!m.cuentaId && m.ultimos4, m.tipo === 'traslado' && !m.destinoId && m.ultimos4Destino];
    const digitos = faltan.find((valor) => valor && !conocidos.has(valor));
    if (digitos) porDigitos.set(digitos, [...(porDigitos.get(digitos) ?? []), m]);
  }
  return [...porDigitos].map(([digitos, lista]) => ({ digitos, movimientos: lista }));
}

export function asignarDigitos(estado, digitos, cuentaId) {
  const cuenta = cuentaDe(estado, cuentaId);
  const sirve = (moneda) => cuenta.clase === 'credito' || cuenta.moneda === moneda;
  const movimientos = [];
  for (const m of estado.movimientos) {
    if (m.estado !== 'por_revisar') continue;
    const origen = !m.cuentaId && m.ultimos4 === digitos && sirve(m.moneda);
    const destino = m.tipo === 'traslado' && !m.destinoId && m.ultimos4Destino === digitos && sirve(m.monedaDestino);
    if (!origen && !destino) continue;
    const nuevo = { ...m, ...(origen && { cuentaId }), ...(destino && { destinoId: cuentaId }) };
    if (nuevo.tipo === 'traslado' && nuevo.cuentaId && nuevo.destinoId) nuevo.estado = 'ok';
    movimientos.push(nuevo);
  }
  return { cuentas: [{ ...cuenta, ultimos4: [...(cuenta.ultimos4 ?? []), digitos] }], movimientos };
}

export function descartarDigitos(estado, digitos) {
  const { movimientos } = digitosSinCuenta(estado).find((grupo) => grupo.digitos === digitos);
  return { movimientos: movimientos.map((m) => ({ ...m, estado: 'ignorado', editado: true })) };
}

export function pendientes(estado) {
  const sinCuenta = new Set(digitosSinCuenta(estado).flatMap(({ movimientos }) => movimientos));
  const anotados = estado.movimientos.filter((m) => m.origen === 'manual' && m.cuentaId && m.estado !== 'ignorado' && !m.tipo.startsWith('ajuste'));
  const preguntar = (m) => {
    const igual = !m.editado && m.origen !== 'manual' && m.estado !== 'ignorado' && anotados.find((otro) => mismoMonto(m, otro)
      && entra(m) === entra(otro) && Math.abs(dia(m) - dia(otro)) <= DIA);
    if (igual) return { m, pregunta: 'repetido', otro: igual };
    const pendiente = m.estado === 'por_revisar';
    if (pendiente && (!m.cuentaId || m.tipo === 'traslado')) return { m, pregunta: 'completar' };
    if (esPrestamo(m) && !m.deudaId && m.estado !== 'ignorado') return { m, pregunta: 'prestamo' };
    if (!pendiente) return null;
    if (!esDePaso(m)) return { m, pregunta: 'clasificar', cuotas: quizasTasaCero(estado, m) };
    const otro = parejaDe(estado, m);
    return otro && (m.tipo === 'de_paso_entrada' || !otro.cuentaId) ? null : { m, pregunta: 'de_paso', otro };
  };
  return estado.movimientos
    .filter((m) => !sinCuenta.has(m))
    .map(preguntar).filter(Boolean)
    .sort((a, b) => b.m.fecha.localeCompare(a.m.fecha));
}

function parejaDe({ movimientos }, m) {
  const [desde, hasta] = m.tipo === 'de_paso_salida' ? [-DIA, 0] : [0, DIA];
  return movimientos
    .filter((otro) => otro.estado === 'por_revisar' && esDePaso(otro) && otro.tipo !== m.tipo && mismoMonto(m, otro)
      && instante(otro) - instante(m) >= desde && instante(otro) - instante(m) <= hasta)
    .sort((a, b) => Math.abs(instante(a) - instante(m)) - Math.abs(instante(b) - instante(m)))[0];
}

function quizasTasaCero(estado, { cuentaId, tipo, monto, moneda, planId }) {
  const { tasaRef, umbralTasaCero = UMBRAL_TASA_CERO } = estado.config;
  const enColones = moneda === 'CRC' ? monto : monto * (tasaRef ?? Infinity);
  return cuentaDe(estado, cuentaId).clase === 'credito' && tipo === 'gasto' && !planId && enColones >= umbralTasaCero;
}

export function faltanPorRevisar(estado) {
  return digitosSinCuenta(estado).length + pendientes(estado).length + correosRaros(estado).length;
}

export const correosRaros = ({ correos }) => correos.filter(({ resultado }) => resultado === 'no_entendido');

export function responderRepetido(m, esElMismo) {
  return { movimientos: [{ ...m, editado: true, estado: esElMismo ? 'ignorado' : m.estado }] };
}

export function responderDePaso(m, otro, si) {
  return {
    movimientos: [m, otro].filter(Boolean).map((parte) => ({
      ...parte, editado: true, ...(si ? { estado: 'ok' } : { tipo: entra(parte) ? 'ingreso' : 'gasto' }),
    })),
  };
}

export const personaDe = ({ concepto = '' }) => concepto.split(/\s+/)
  .filter((palabra) => !/^(pago|abono|pr[eé]stamo|de|del|a|para)$/i.test(palabra)).join(' ');

export function responderPrestamo(estado, m, respuesta) {
  return prestamoDesde(estado, { ...m, estado: 'ok', editado: true }, respuesta);
}

export const sePuedeRecordar = (m) => Boolean(!entra(m) && (m.comercio || (esSinpe(m) && m.concepto)));

export function clasificar(estado, m, { tipo = m.tipo, categoriaId, subtipoId, cuotas, siempre }, hoy) {
  const conCategoria = ['gasto', 'ingreso'].includes(tipo);
  if (conCategoria && !categoriaId) throw new Error('Elige una categoría.');
  const categoria = conCategoria ? { categoriaId, ...(subtipoId && { subtipoId }) } : {};
  const resolver = (movimiento, extra) => movimientoDesde(estado, {
    ...movimiento, categoriaId: undefined, subtipoId: undefined, tipo, ...categoria, ...extra,
  }, hoy);
  const cambios = resolver(m, { cuotas });
  if (!siempre || !sePuedeRecordar(m)) return cambios;
  if (m.comercio) {
    cambios.config = [conRegla(estado, 'reglasCategoria', m.comercio, categoria)];
    const iguales = pendientes(estado).filter((p) => p.m !== m && p.pregunta === 'clasificar' && !p.cuotas && p.m.comercio === m.comercio);
    cambios.movimientos.push(...iguales.flatMap((p) => resolver(p.m).movimientos));
  } else {
    cambios.config = [conRegla(estado, 'palabras', m.concepto, { accion: ACCIONES[tipo], ...categoria })];
  }
  return cambios;
}

function conRegla({ config }, tabla, nombre, regla) {
  return { ...config, id: 'config', [tabla]: { ...config[tabla], [nombre]: regla } };
}
