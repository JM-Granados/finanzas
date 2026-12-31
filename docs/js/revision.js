import { gastosDe } from './analisis.js';
import { esPrestamo, fijosPendientes } from './deudas.js';
import { aCRC, formato } from './dinero.js';
import { fijosAlDia } from './eventos.js';
import { sumarDias } from './fechas.js';
import { costoDe, entra, partesDe } from './movimientos.js';
import { exigir, movimientoDesde, pagarFijo, prestamoDesde, slug, tiposDeParte } from './registro.js';

const DIA = 24 * 60 * 60 * 1000;
const DOS_HORAS = 2 * 60 * 60 * 1000;
const UMBRAL_TASA_CERO = 5000000;
const UN_MES = [26, 35];
const PARECIDO = 0.2;
const ACCIONES = {
  gasto: 'gasto', de_paso_salida: 'de_paso', de_paso_entrada: 'de_paso',
  presto: 'prestamo', me_prestan: 'prestamo', abono_mio: 'pago_prestamo', abono_recibido: 'pago_prestamo', ahorro: 'ahorro',
};

export const esSinpe = ({ id }) => Boolean(id?.startsWith('sinpe-'));

const instante = ({ fecha }) => Date.parse(`${fecha}:00Z`);
const dia = ({ fecha }) => Date.parse(fecha.slice(0, 10));
const mismoMonto = (a, b) => a.monto === b.monto && a.moneda === b.moneda;
const esDePaso = ({ tipo }) => tipo.startsWith('de_paso');
const entraA = (cuentaId, m) => entra(m) || (m.tipo === 'traslado' && m.destinoId === cuentaId);
const cuentaDe = ({ cuentas }, id) => cuentas.find((cuenta) => cuenta.id === id);

export function correoAtrasado({ correo, sincronizado }) {
  return Boolean(correo) && Date.parse(sincronizado) - Date.parse(correo) > DOS_HORAS;
}

export function digitosSinCuenta({ cuentas, movimientos }) {
  const conocidos = new Set(cuentas.flatMap(({ ultimos4 = [], terminado }) => (terminado ? [] : ultimos4)));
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
  return {
    movimientos: movimientos.map((m) => ({ ...m, estado: 'ignorado', editado: true })),
    config: [{ ...estado.config, id: 'config', digitosAjenos: [...estado.config.digitosAjenos ?? [], digitos] }],
  };
}

const claveDeCobro = ({ cuentaId, ultimos4, comercio, monto, moneda }) => [cuentaId ?? ultimos4, slug(comercio), monto, moneda].join();

function cobrosDobles({ movimientos }) {
  const cobros = Map.groupBy(movimientos.filter((m) => m.origen === 'bac' && m.tipo === 'gasto' && m.comercio && m.estado !== 'ignorado'), claveDeCobro);
  const dobles = new Map();
  for (const iguales of cobros.values()) {
    iguales.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
    iguales.slice(1).forEach((m, i) => { if (!m.editado && instante(m) - instante(iguales[i]) < DOS_HORAS) dobles.set(m, iguales[i]); });
  }
  return dobles;
}

export function pendientes(estado) {
  const dobles = cobrosDobles(estado);
  const sinCuenta = new Set(digitosSinCuenta(estado).flatMap(({ movimientos }) => movimientos));
  const anotados = estado.movimientos.filter((m) => m.origen === 'manual' && m.cuentaId && m.estado !== 'ignorado' && !m.tipo.startsWith('ajuste'));
  const preguntar = (m) => {
    const igual = !m.editado && m.origen !== 'manual' && m.estado !== 'ignorado' && anotados.find((otro) => mismoMonto(m, otro)
      && entra(m) === entraA(m.cuentaId, otro) && Math.abs(dia(m) - dia(otro)) <= DIA);
    if (igual) return { m, pregunta: 'repetido', otro: igual };
    if (dobles.has(m)) return { m, pregunta: 'doble', otro: dobles.get(m) };
    const pendiente = m.estado === 'por_revisar';
    if (pendiente && (!m.cuentaId || m.tipo === 'traslado')) return { m, pregunta: 'completar' };
    if (esPrestamo(m) && !m.deudaId && m.estado !== 'ignorado') return { m, pregunta: 'prestamo' };
    if (!pendiente) return null;
    const posibles = m.directo && !m.editado && m.tipo === 'gasto' ? cuentasDeTraspaso(estado, m).filter(({ clase, vence }) => clase === 'ahorro' && !vence) : [];
    if (posibles.length) return { m, pregunta: 'traspaso', posibles };
    if (!esDePaso(m)) return { m, pregunta: 'clasificar', cuotas: quizasTasaCero(estado, m) };
    const otro = parejaDe(estado, m);
    return otro && (m.tipo === 'de_paso_entrada' || !otro.cuentaId) ? null : { m, pregunta: 'de_paso', otro };
  };
  return estado.movimientos
    .filter((m) => !sinCuenta.has(m))
    .map(preguntar).filter(Boolean)
    .sort((a, b) => b.m.fecha.localeCompare(a.m.fecha));
}

export const cuentasDeTraspaso = ({ cuentas }, { cuentaId, moneda }) => cuentas
  .filter((cuenta) => cuenta.clase !== 'credito' && cuenta.id !== cuentaId && (!moneda || cuenta.moneda === moneda) && !cuenta.terminado);

function parejaDe({ movimientos }, m) {
  const [desde, hasta] = m.tipo === 'de_paso_salida' ? [-DIA, 0] : [0, DIA];
  return movimientos
    .filter((otro) => otro.estado === 'por_revisar' && esDePaso(otro) && otro.tipo !== m.tipo && mismoMonto(m, otro)
      && instante(otro) - instante(m) >= desde && instante(otro) - instante(m) <= hasta)
    .sort((a, b) => Math.abs(instante(a) - instante(m)) - Math.abs(instante(b) - instante(m)))[0];
}

function quizasTasaCero(estado, { cuentaId, tipo, monto, moneda, planId }) {
  const { tasaRef } = estado.config;
  const enColones = moneda === 'CRC' ? monto : monto * (tasaRef ?? Infinity);
  return cuentaDe(estado, cuentaId).clase === 'credito' && tipo === 'gasto' && !planId && enColones >= UMBRAL_TASA_CERO;
}

export function faltanPorRevisar(estado) {
  return digitosSinCuenta(estado).length + pendientes(estado).length + correosRaros(estado).length;
}

export const correosRaros = ({ correos }) => correos.filter(({ resultado }) => resultado === 'no_entendido');

export function responderRepetido(m, esElMismo) {
  return { movimientos: [{ ...m, editado: true, estado: esElMismo ? 'ignorado' : m.estado }] };
}

export const responderDoble = (m) => ({ movimientos: [{ ...m, editado: true, descripcion: 'Cobro doble, por reclamar' }] });

export function responderDePaso(m, otro, si) {
  return {
    movimientos: [m, otro].filter(Boolean).map((parte) => ({
      ...parte, editado: true, ...(si ? { estado: 'ok' } : { tipo: entra(parte) ? 'ingreso' : 'gasto' }),
    })),
  };
}

export function sePuedeDividir(estado, m) {
  const cuenta = cuentaDe(estado, m.cuentaId);
  return Boolean(cuenta) && !m.planId && ['gasto', 'ingreso', 'de_paso_salida', 'de_paso_entrada'].includes(m.tipo) && (cuenta.clase !== 'credito' || !entra(m));
}

export function sugerirDivision({ movimientos }, m) {
  if (entra(m) || !esSinpe(m)) return undefined;
  const pasaron = (antes, despues) => instante(despues) - instante(antes);
  const yaSalio = (otro) => movimientos.some((salida) => salida !== m && salida.estado !== 'ignorado' && !entra(salida)
    && pasaron(otro, salida) >= 0 && pasaron(otro, salida) <= DIA && partesDe(salida).some((parte) => mismoMonto(parte, otro)));
  return movimientos
    .filter((otro) => otro.cuentaId && (otro.tipo === 'de_paso_entrada' || (otro.tipo === 'ingreso' && otro.estado === 'por_revisar')) && otro.estado !== 'ignorado'
      && otro.moneda === m.moneda && otro.monto < m.monto && pasaron(otro, m) >= 0 && pasaron(otro, m) <= DIA && !yaSalio(otro))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
}

export function dividir(estado, m, partes, hoy) {
  const tipo = entra(m) ? 'ingreso' : 'gasto';
  const resta = m.monto - partes.reduce((total, { monto }) => total + monto, 0);
  exigir(sePuedeDividir(estado, m), 'Este movimiento no se puede dividir. Las compras a cuotas y las devoluciones de la tarjeta van enteras.');
  exigir(partes.length > 1, 'Hacen falta al menos dos partes.');
  exigir(partes.every(({ monto }) => monto > 0), 'Cada parte lleva un monto mayor que cero.');
  exigir(partes.every((parte) => tiposDeParte(tipo).includes(parte.tipo)), `Cada parte es ${tipo} o De paso.`);
  exigir(partes.every((parte) => parte.tipo !== tipo || parte.categoriaId), 'Elige la categoría de cada parte.');
  exigir(!resta, `${resta > 0 ? 'Faltan' : 'Sobran'} ${formato(Math.abs(resta), m.moneda)} por repartir.`);
  const cambios = movimientoDesde(estado, { ...m, tipo, categoriaId: undefined, subtipoId: undefined, devuelveId: undefined, apartadoId: undefined, partes }, hoy);
  const entro = sugerirDivision(estado, m);
  if (entro && partes.some((parte) => esDePaso(parte) && parte.monto === entro.monto)) {
    const { categoriaId, subtipoId, ...resto } = entro;
    cambios.movimientos.push({ ...resto, tipo: 'de_paso_entrada', estado: 'ok', editado: true });
  }
  return cambios;
}

export function quitarDivision({ partes, ...m }) {
  return { movimientos: [{ ...m, estado: 'por_revisar', editado: true }] };
}

export function gastosParaDevolver(estado, m) {
  const { cuentas, config: { tasaRef } } = estado;
  if (m.moneda !== 'CRC' && !tasaRef) return [];
  const enColones = (otro) => tasaRef || costoDe(cuentas, otro).moneda === 'CRC';
  const hasta = m.fecha.slice(0, 10);
  const movimientos = estado.movimientos.filter((otro) => otro.id !== m.id && enColones(otro));
  const gastos = gastosDe({ ...estado, movimientos, planes: [] }, sumarDias(hasta, -90), hasta).filter((gasto) => gasto.m.tipo === 'gasto' && !gasto.m.deudaId);
  const porMovimiento = Map.groupBy(gastos, (gasto) => gasto.m.id);
  const minimo = aCRC(m.monto, m.moneda, tasaRef);
  const mismoComercio = (gasto) => Number(Boolean(m.comercio) && gasto.m.comercio === m.comercio);
  return movimientos
    .map((otro) => ({ m: otro, queda: (porMovimiento.get(otro.id) ?? []).reduce((total, { monto }) => total + monto, 0) }))
    .filter(({ m: { id }, queda }) => porMovimiento.has(id) && (queda >= minimo || id === m.devuelveId))
    .sort((a, b) => mismoComercio(b) - mismoComercio(a) || b.m.fecha.localeCompare(a.m.fecha));
}

export const personaDe = ({ concepto = '' }) => concepto.split(/\s+/)
  .filter((palabra) => !/^(pago|abono|pr[eé]stamo|de|del|a|para)$/i.test(palabra)).join(' ');

export function responderPrestamo(estado, m, respuesta) {
  return prestamoDesde(estado, { ...m, estado: 'ok', editado: true }, respuesta);
}

export const sinRecibo = ({ origen, comercio = '' }) => origen === 'bac' && /\buber\b(?!\W+(one|pass)\b)/i.test(comercio);

export const sePuedeRecordar = (m) => Boolean(!entra(m) && !sinRecibo(m) && (m.comercio || (esSinpe(m) && m.concepto)));

export function nombreDeRegla({ comercio, concepto }) {
  if (!comercio) return concepto;
  const nombre = comercio.replaceAll(',', '').replace(/([\s#-]+\d+)+\s*$/, '').trim();
  const cualquiera = /^(super|tienda|soda|farmacia|restaurante|bar|pulperia|parqueo|hotel)$/.test(slug(nombre));
  return cualquiera || nombre.replace(/\P{L}/gu, '').length < 3 ? comercio : nombre;
}

const claveDeFijo = (m) => slug(nombreDeRegla(m));
const diasEntre = (antes, despues) => (dia(despues) - dia(antes)) / DIA;
const seParecen = (a, b) => a.moneda === b.moneda && Math.abs(a.monto - b.monto) <= PARECIDO * Math.max(a.monto, b.monto);

export function fijoSugerido(estado, hoy) {
  const { movimientos, fijos, config: { noSonFijos = [] } } = estado;
  const cobros = movimientos.filter((m) => m.tipo === 'gasto' && m.origen === 'bac' && m.estado === 'ok' && m.comercio && !m.planId)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  const preguntados = fijosPendientes(fijosAlDia(estado, hoy), movimientos, hoy).map(({ posible }) => posible);
  const porComercio = Map.groupBy(cobros, claveDeFijo);
  for (const m of cobros.filter((cobro) => diasEntre(cobro, { fecha: hoy }) <= UN_MES[1])) {
    const clave = claveDeFijo(m);
    const suyos = porComercio.get(clave).filter((otro) => otro !== m);
    const conocido = m.fijoId || preguntados.includes(m) || noSonFijos.includes(clave)
      || suyos.some((otro) => otro.fijoId && seParecen(otro, m)) || fijos.some(({ nombre }) => contiene(m.comercio, nombre));
    const [previo] = suyos;
    const cadaMes = previo && seParecen(previo, m) && diasEntre(previo, m) >= UN_MES[0] && diasEntre(previo, m) <= UN_MES[1];
    if (!conocido && (m.automatico || cadaMes)) return { m, previo };
  }
  return undefined;
}

export function aceptarFijo(estado, m) {
  const proximo = m.fecha.slice(0, 10);
  return pagarFijo(estado, {
    id: crypto.randomUUID(), nombre: nombreDeRegla(m), monto: m.monto, moneda: m.moneda, dia: Number(proximo.slice(8)), cadaMeses: 1, proximo,
    ...(m.automatico && { automatico: true }),
  }, m);
}

export const noEsFijo = ({ config }, m) => ({ config: [{ ...config, id: 'config', noSonFijos: [...config.noSonFijos ?? [], claveDeFijo(m)] }] });

const contiene = (texto, frase) => `-${slug(texto)}-`.includes(`-${slug(frase)}-`);

function exigirCuenta(posibles, elegida) {
  if (!posibles.some(({ id }) => id === elegida)) throw new Error('Elige la cuenta.');
}

export function clasificar(estado, m, { tipo: elegido = m.tipo, categoriaId, subtipoId, devuelveId, ahorroId, apartadoId, cuotas, siempre }, hoy) {
  const devuelve = elegido === 'me_devuelven';
  const ahorra = elegido === 'ahorro';
  if (devuelve && !devuelveId) throw new Error('Elige el gasto que te devuelven.');
  if (ahorra) exigirCuenta(cuentasDeTraspaso(estado, m), ahorroId);
  const tipo = devuelve ? 'ingreso' : ahorra ? 'traslado' : elegido;
  const lados = ahorra && (entra(m) ? { cuentaId: ahorroId, destinoId: m.cuentaId } : { destinoId: ahorroId });
  const conCategoria = !devuelve && ['gasto', 'ingreso'].includes(tipo);
  if (conCategoria && !categoriaId) throw new Error('Elige una categoría.');
  const categoria = conCategoria ? { categoriaId, ...(subtipoId && { subtipoId }) } : {};
  const resolver = (movimiento, extra) => movimientoDesde(estado, {
    ...movimiento, categoriaId: undefined, subtipoId: undefined, devuelveId: devuelve ? devuelveId : undefined, tipo, ...categoria, ...lados, ...extra,
  }, hoy);
  const cambios = resolver(m, { cuotas, apartadoId });
  if (!siempre || !sePuedeRecordar(m)) return cambios;
  const nombre = nombreDeRegla(m);
  Object.assign(cambios, guardarRegla(estado, m.comercio ? 'reglasCategoria' : 'palabras', nombre, { tipo: elegido, ahorroId, ...categoria }));
  if (m.comercio) {
    const iguales = pendientes(estado).filter((p) => p.m !== m && p.pregunta === 'clasificar' && !p.cuotas && p.m.tipo === m.tipo && p.m.comercio && contiene(p.m.comercio, nombre));
    cambios.movimientos.push(...iguales.flatMap((p) => resolver(p.m).movimientos));
  }
  return cambios;
}

export const tipoDeRegla = ({ accion = 'gasto' }) => Object.keys(ACCIONES).find((tipo) => ACCIONES[tipo] === accion);

export function guardarRegla(estado, tabla, nombre, { tipo = 'gasto', categoriaId, subtipoId, ahorroId }) {
  const { config } = estado;
  if (tipo === 'gasto' && !categoriaId) throw new Error('Elige una categoría.');
  if (tipo === 'ahorro') exigirCuenta(estado.cuentas, ahorroId);
  const categoria = tipo === 'gasto' ? { categoriaId, ...(subtipoId && { subtipoId }) } : {};
  const regla = tabla === 'palabras' ? { accion: ACCIONES[tipo], ...categoria, ...(tipo === 'ahorro' && { destinoId: ahorroId }) } : categoria;
  const otras = Object.entries(config[tabla] ?? {}).filter(([otra]) => slug(otra) !== slug(nombre));
  return { config: [{ ...config, id: 'config', [tabla]: { ...Object.fromEntries(otras), [nombre]: regla } }] };
}

export function borrarRegla({ config }, tabla, nombre) {
  const { [nombre]: borrada, ...resto } = config[tabla];
  return { config: [{ ...config, id: 'config', [tabla]: resto }] };
}
